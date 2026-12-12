from datetime import date, datetime, timedelta, timezone
from pathlib import Path
import sqlite3
from typing import Any, Optional

import joblib
import numpy as np
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import RandomForestRegressor
from sklearn.impute import SimpleImputer
from sklearn.metrics import mean_absolute_error, r2_score, root_mean_squared_error
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder

try:
    from backend.ml.generate_dataset import (
        HISTORICAL_CSV_PATH,
        HISTORICAL_FACILITY_PROFILES,
        generate_historical_csv,
    )
except ModuleNotFoundError:
    from ml.generate_dataset import (
        HISTORICAL_CSV_PATH,
        HISTORICAL_FACILITY_PROFILES,
        generate_historical_csv,
    )

ML_DIR = Path(__file__).resolve().parent
MODEL_ARTIFACT_PATH = ML_DIR / "model_artifact.joblib"

CATEGORICAL_FEATURES = [
    "facility_id",
    "facility_type",
    "sport",
    "location",
    "day_of_week",
]
NUMERIC_FEATURES = [
    "is_weekend",
    "hour_of_day",
    "duration_minutes",
    "hourly_rate",
]
MODEL_FEATURE_COLUMNS = CATEGORICAL_FEATURES + NUMERIC_FEATURES

ALL_DATASET_COLUMNS = [
    "facility_id",
    "facility_type",
    "sport",
    "location",
    "booking_date",
    "day_of_week",
    "is_weekend",
    "hour_of_day",
    "duration_minutes",
    "hourly_rate",
    "demand_count",
    "data_source",
]


def _count_statuses(records: pd.DataFrame) -> dict[str, int]:
    if records.empty:
        return {"confirmed": 0, "pending": 0, "rejected": 0, "cancelled": 0}
    counts = records["booking_status"].value_counts().to_dict()
    return {
        "confirmed": int(counts.get("confirmed", 0)),
        "pending": int(counts.get("pending", 0)),
        "rejected": int(counts.get("rejected", 0)),
        "cancelled": int(counts.get("cancelled", 0)),
    }


def extract_live_bookings_df(db_path: Path) -> pd.DataFrame:
    """Extract actual booking records from SQLite playspace.db."""
    if not db_path.exists():
        return pd.DataFrame()

    conn = sqlite3.connect(db_path)
    conn.row_factory = sqlite3.Row
    try:
        rows = conn.execute(
            """
            SELECT
                b.id AS booking_id,
                b.facility_id,
                f.type AS facility_type,
                f.sport,
                f.location,
                b.booking_date,
                b.start_time,
                b.duration_minutes,
                b.hourly_rate,
                b.booking_status,
                f.opening_time,
                f.closing_time
            FROM bookings b
            JOIN facilities f ON f.id = b.facility_id
            ORDER BY b.booking_date ASC, b.start_time ASC
            """
        ).fetchall()
    finally:
        conn.close()

    records: list[dict[str, Any]] = []
    for r in rows:
        try:
            dt = datetime.strptime(r["booking_date"], "%Y-%m-%d").date()
            day_of_week = dt.strftime("%a")
            is_weekend = 1 if day_of_week in ("Sat", "Sun") else 0
        except ValueError:
            continue

        hour_of_day = (
            int(r["start_time"].split(":")[0]) if ":" in r["start_time"] else 0
        )
        open_hour = (
            int(r["opening_time"].split(":")[0])
            if r["opening_time"] and ":" in r["opening_time"]
            else 6
        )
        close_hour = (
            int(r["closing_time"].split(":")[0])
            if r["closing_time"] and ":" in r["closing_time"]
            else 21
        )

        records.append(
            {
                "record_id": f"LIVE-{r['booking_id']}",
                "data_source": "actual_live_db",
                "facility_id": str(r["facility_id"]),
                "facility_type": str(r["facility_type"]),
                "sport": str(r["sport"]).strip().title(),
                "location": str(r["location"]).strip(),
                "booking_date": r["booking_date"],
                "day_of_week": day_of_week,
                "is_weekend": is_weekend,
                "hour_of_day": hour_of_day,
                "duration_minutes": int(r["duration_minutes"]),
                "hourly_rate": int(r["hourly_rate"]),
                "booking_status": str(r["booking_status"]).lower(),
                "open_hour": open_hour,
                "close_hour": close_hour,
            }
        )

    return pd.DataFrame(records)


def load_historical_bookings_df(csv_path: Path = HISTORICAL_CSV_PATH) -> pd.DataFrame:
    """Load synthetic historical booking records from CSV."""
    if not csv_path.exists():
        generate_historical_csv(csv_path)

    df = pd.read_csv(csv_path)
    df["facility_id"] = df["facility_id"].astype(str)
    df["sport"] = df["sport"].astype(str).str.strip().str.title()
    df["data_source"] = "synthetic_historical_sample"
    df["booking_status"] = df["booking_status"].astype(str).str.lower()
    return df


def build_aggregated_dataset(
    db_path: Path, csv_path: Path = HISTORICAL_CSV_PATH
) -> tuple[pd.DataFrame, dict[str, Any]]:
    """
    Aggregate historical synthetic records and actual live SQLite records into
    (facility_id, booking_date, hour_of_day) observations.

    Rejected and cancelled bookings are NEVER counted as demand_count.
    Only confirmed bookings contribute to demand_count.
    """
    hist_raw = load_historical_bookings_df(csv_path)
    live_raw = extract_live_bookings_df(db_path)

    hist_statuses = _count_statuses(hist_raw)
    live_statuses = _count_statuses(live_raw)

    # Filter strictly to confirmed bookings for completed demand count
    hist_confirmed = hist_raw[hist_raw["booking_status"] == "confirmed"].copy()
    live_confirmed = (
        live_raw[live_raw["booking_status"] == "confirmed"].copy()
        if not live_raw.empty
        else pd.DataFrame()
    )

    obs_rows: list[dict[str, Any]] = []

    # 1. Aggregate synthetic historical schedule grid (includes 0-demand open slots)
    hist_counts = (
        hist_confirmed.groupby(["facility_id", "booking_date", "hour_of_day"])
        .size()
        .to_dict()
        if not hist_confirmed.empty
        else {}
    )
    hist_dates = sorted(hist_raw["booking_date"].unique().tolist())

    for d_str in hist_dates:
        dt = datetime.strptime(d_str, "%Y-%m-%d").date()
        dow = dt.strftime("%a")
        is_wknd = 1 if dow in ("Sat", "Sun") else 0
        for fac in HISTORICAL_FACILITY_PROFILES:
            fid_str = str(fac["facility_id"])
            for hr in range(fac["open_hour"], fac["close_hour"]):
                demand = int(hist_counts.get((fid_str, d_str, hr), 0))
                obs_rows.append(
                    {
                        "facility_id": fid_str,
                        "facility_type": fac["facility_type"],
                        "sport": fac["sport"].title(),
                        "location": fac["location"],
                        "booking_date": d_str,
                        "day_of_week": dow,
                        "is_weekend": is_wknd,
                        "hour_of_day": hr,
                        "duration_minutes": fac["duration_minutes"],
                        "hourly_rate": fac["hourly_rate"],
                        "demand_count": demand,
                        "data_source": "synthetic_historical_sample",
                    }
                )

    # 2. Aggregate actual live SQLite records on dates with real bookings
    if not live_raw.empty:
        live_counts = (
            live_confirmed.groupby(["facility_id", "booking_date", "hour_of_day"])
            .size()
            .to_dict()
            if not live_confirmed.empty
            else {}
        )
        seen_live_fac_dates = (
            live_raw[
                [
                    "facility_id",
                    "facility_type",
                    "sport",
                    "location",
                    "booking_date",
                    "day_of_week",
                    "is_weekend",
                    "duration_minutes",
                    "hourly_rate",
                    "open_hour",
                    "close_hour",
                ]
            ]
            .drop_duplicates(subset=["facility_id", "booking_date"])
            .to_dict(orient="records")
        )
        for fac_day in seen_live_fac_dates:
            open_hr = int(fac_day["open_hour"])
            close_hr = max(open_hr + 1, int(fac_day["close_hour"]))
            for hr in range(open_hr, close_hr):
                demand = int(
                    live_counts.get(
                        (fac_day["facility_id"], fac_day["booking_date"], hr), 0
                    )
                )
                obs_rows.append(
                    {
                        "facility_id": fac_day["facility_id"],
                        "facility_type": fac_day["facility_type"],
                        "sport": fac_day["sport"],
                        "location": fac_day["location"],
                        "booking_date": fac_day["booking_date"],
                        "day_of_week": fac_day["day_of_week"],
                        "is_weekend": int(fac_day["is_weekend"]),
                        "hour_of_day": hr,
                        "duration_minutes": int(fac_day["duration_minutes"]),
                        "hourly_rate": int(fac_day["hourly_rate"]),
                        "demand_count": demand,
                        "data_source": "actual_live_db",
                    }
                )

    agg_df = pd.DataFrame(obs_rows, columns=ALL_DATASET_COLUMNS)
    agg_df = agg_df.sort_values(["booking_date", "facility_id", "hour_of_day"]).reset_index(
        drop=True
    )

    synthetic_obs = int((agg_df["data_source"] == "synthetic_historical_sample").sum())
    actual_obs = int((agg_df["data_source"] == "actual_live_db").sum())

    summary = {
        "raw_records": {
            "actual_live_total": int(len(live_raw)),
            "actual_live_statuses": live_statuses,
            "synthetic_historical_total": int(len(hist_raw)),
            "synthetic_historical_statuses": hist_statuses,
            "combined_raw_total": int(len(live_raw) + len(hist_raw)),
        },
        "aggregated_observations": {
            "total_observations": int(len(agg_df)),
            "actual_live_observations": actual_obs,
            "synthetic_historical_observations": synthetic_obs,
        },
        "features": MODEL_FEATURE_COLUMNS,
        "target": "demand_count",
        "excluded_statuses_from_demand": ["rejected", "cancelled", "pending"],
    }
    return agg_df, summary


def train_and_evaluate(
    db_path: Path,
    csv_path: Path = HISTORICAL_CSV_PATH,
    artifact_path: Path = MODEL_ARTIFACT_PATH,
) -> dict[str, Any]:
    """
    Perform a time-aware chronological split (80% earliest dates train, 20% latest dates test),
    train RandomForestRegressor inside a leak-free Scikit-learn Pipeline, evaluate MAE/RMSE/R²,
    and persist the model artifact.
    """
    agg_df, dataset_summary = build_aggregated_dataset(db_path, csv_path)

    unique_dates = sorted(agg_df["booking_date"].unique().tolist())
    split_idx = max(1, int(len(unique_dates) * 0.8))

    if len(unique_dates) < 5 or len(agg_df) < 50 or split_idx >= len(unique_dates):
        artifact = {
            "status": "insufficient_data",
            "algorithm": "RandomForestRegressor",
            "trained_at": datetime.now(timezone.utc).isoformat(),
            "dataset_summary": dataset_summary,
            "split": {
                "method": "time_aware_chronological",
                "train_size": int(len(agg_df)),
                "test_size": 0,
                "train_dates": unique_dates,
                "test_dates": [],
            },
            "metrics": None,
            "pipeline": None,
            "message": "Insufficient chronological observations to reliably evaluate on a held-out test set.",
        }
        artifact_path.parent.mkdir(parents=True, exist_ok=True)
        joblib.dump(artifact, artifact_path)
        return artifact

    train_dates = set(unique_dates[:split_idx])
    test_dates = set(unique_dates[split_idx:])

    train_df = agg_df[agg_df["booking_date"].isin(train_dates)].copy()
    test_df = agg_df[agg_df["booking_date"].isin(test_dates)].copy()

    X_train = train_df[MODEL_FEATURE_COLUMNS]
    y_train = train_df["demand_count"].astype(float)
    X_test = test_df[MODEL_FEATURE_COLUMNS]
    y_test = test_df["demand_count"].astype(float)

    preprocessor = ColumnTransformer(
        transformers=[
            (
                "cat",
                OneHotEncoder(handle_unknown="ignore"),
                CATEGORICAL_FEATURES,
            ),
            (
                "num",
                SimpleImputer(strategy="median"),
                NUMERIC_FEATURES,
            ),
        ]
    )

    pipeline = Pipeline(
        steps=[
            ("preprocessor", preprocessor),
            (
                "regressor",
                RandomForestRegressor(
                    n_estimators=120,
                    max_depth=6,
                    min_samples_leaf=8,
                    random_state=42,
                    n_jobs=1,
                ),
            ),
        ]
    )

    pipeline.fit(X_train, y_train)
    y_pred = pipeline.predict(X_test)

    if len(y_test) < 2 or y_test.nunique() < 2:
        metrics = None
        eval_status = "insufficient_variance_in_test_set"
    else:
        mae = round(float(mean_absolute_error(y_test, y_pred)), 4)
        rmse = round(float(root_mean_squared_error(y_test, y_pred)), 4)
        r2 = round(float(r2_score(y_test, y_pred)), 4)
        metrics = {"mae": mae, "rmse": rmse, "r2": r2}
        eval_status = "evaluated"

    artifact = {
        "status": "trained",
        "evaluation_status": eval_status,
        "algorithm": "RandomForestRegressor",
        "trained_at": datetime.now(timezone.utc).isoformat(),
        "dataset_summary": dataset_summary,
        "split": {
            "method": "time_aware_chronological_80_20",
            "train_size": int(len(train_df)),
            "test_size": int(len(test_df)),
            "train_date_range": f"{min(train_dates)} to {max(train_dates)}",
            "test_date_range": f"{min(test_dates)} to {max(test_dates)}",
        },
        "metrics": metrics,
        "pipeline": pipeline,
        "message": (
            "RandomForestRegressor trained and evaluated on chronological holdout test set."
            if metrics
            else "Model trained, but test split lacked variance for evaluation."
        ),
    }

    artifact_path.parent.mkdir(parents=True, exist_ok=True)
    joblib.dump(artifact, artifact_path)
    return artifact


def load_or_train_artifact(
    db_path: Path,
    csv_path: Path = HISTORICAL_CSV_PATH,
    artifact_path: Path = MODEL_ARTIFACT_PATH,
) -> dict[str, Any]:
    if artifact_path.exists():
        artifact = joblib.load(artifact_path)
        if artifact.get("pipeline") is not None:
            return artifact
    return train_and_evaluate(db_path, csv_path, artifact_path)


def _parse_hhmm_minutes(hhmm: Optional[str], fallback_minutes: int) -> int:
    if not hhmm or ":" not in hhmm:
        return fallback_minutes
    try:
        h_str, m_str = hhmm.strip().split(":", 1)
        return int(h_str) * 60 + int(m_str)
    except ValueError:
        return fallback_minutes


def _minutes_to_hhmm(total_minutes: int) -> str:
    return f"{total_minutes // 60:02d}:{total_minutes % 60:02d}"


def _slot_model_hour(start_minutes: int) -> int:
    """
    Map slot start time to the closest trained integer hour bucket (6..21)
    without truncating half-hour starts like 05:30 into an out-of-range 05:00.
    """
    rounded_hour = (start_minutes + 30) // 60
    return max(6, min(21, rounded_hour))


DEMAND_LEVEL_THRESHOLDS = {
    "low_max": 0.50,
    "moderate_max": 1.00,
    "legend": {
        "low": "< 0.50 expected bookings/slot",
        "moderate": "0.50 – 0.99 expected bookings/slot",
        "high": ">= 1.00 expected bookings/slot",
    },
}


def classify_demand_level(predicted_slot_demand: float) -> str:
    if predicted_slot_demand >= DEMAND_LEVEL_THRESHOLDS["moderate_max"]:
        return "High"
    if predicted_slot_demand >= DEMAND_LEVEL_THRESHOLDS["low_max"]:
        return "Moderate"
    return "Low"


def build_facility_slots_for_date(
    facility: dict[str, Any], target_date: date
) -> list[dict[str, Any]]:
    """
    Generate valid operating slots for a facility on target_date using its actual
    opening_time, closing_time, slot_duration_minutes, and available_days.
    Returns [] if the facility is closed on target_date's day of week.
    """
    dow = target_date.strftime("%a")
    available_days = facility.get("available_days") or []
    if available_days and dow not in available_days:
        return []

    open_mins = _parse_hhmm_minutes(facility.get("opening_time"), 6 * 60)
    close_mins = _parse_hhmm_minutes(facility.get("closing_time"), 21 * 60)
    step_mins = max(15, int(facility.get("slot_duration_minutes") or 60))

    if open_mins + step_mins > close_mins:
        return []

    is_wknd = 1 if dow in ("Sat", "Sun") else 0
    slots: list[dict[str, Any]] = []
    cursor = open_mins

    while cursor + step_mins <= close_mins:
        start_str = _minutes_to_hhmm(cursor)
        end_str = _minutes_to_hhmm(cursor + step_mins)
        model_hour = _slot_model_hour(cursor)
        slots.append(
            {
                "start_minutes": cursor,
                "start_time": start_str,
                "end_time": end_str,
                "slot_label": f"{start_str} – {end_str}",
                "hour_bucket": model_hour,
                "features": {
                    "facility_id": str(facility["id"]),
                    "facility_type": str(facility["type"]),
                    "sport": str(facility["sport"]).strip().title(),
                    "location": str(facility["location"]).strip(),
                    "day_of_week": dow,
                    "is_weekend": is_wknd,
                    "hour_of_day": model_hour,
                    "duration_minutes": step_mins,
                    "hourly_rate": int(facility["price"]),
                },
            }
        )
        cursor += step_mins

    return slots


def _predict_rows(pipeline: Pipeline, rows: list[dict[str, Any]]) -> np.ndarray:
    df = pd.DataFrame(rows)[MODEL_FEATURE_COLUMNS]
    preds = pipeline.predict(df)
    return np.clip(preds, 0.0, None)


def predict_facility_slot(
    artifact: dict[str, Any],
    facility: dict[str, Any],
    booking_date_str: str,
    start_time_str: str,
) -> dict[str, Any]:
    pipeline: Optional[Pipeline] = artifact.get("pipeline")
    if pipeline is None:
        raise ValueError("Trained model pipeline is not available.")

    dt = datetime.strptime(booking_date_str, "%Y-%m-%d").date()
    dow = dt.strftime("%a")
    is_wknd = 1 if dow in ("Sat", "Sun") else 0
    start_mins = _parse_hhmm_minutes(start_time_str, 18 * 60)
    normalized_start = _minutes_to_hhmm(start_mins)

    valid_slots = build_facility_slots_for_date(facility, dt)
    if not valid_slots:
        return {
            "facility_id": facility["id"],
            "facility_name": facility["name"],
            "sport": facility["sport"],
            "booking_date": booking_date_str,
            "day_of_week": dow,
            "is_weekend": bool(is_wknd),
            "is_open": False,
            "hour_of_day": _slot_model_hour(start_mins),
            "start_time": normalized_start,
            "predicted_slot_demand": 0.0,
            "predicted_daily_demand": 0.0,
            "valid_slot_count": 0,
            "demand_level": "Low",
            "thresholds": DEMAND_LEVEL_THRESHOLDS["legend"],
            "status_note": f"{facility['name']} is closed on {dt.strftime('%A')}s.",
            "algorithm": artifact["algorithm"],
        }

    feature_rows = [s["features"] for s in valid_slots]
    preds = _predict_rows(pipeline, feature_rows)
    daily_total = round(float(np.sum(preds)), 2)

    slot_map = {
        valid_slots[idx]["start_time"]: round(float(preds[idx]), 2)
        for idx in range(len(valid_slots))
    }

    if normalized_start in slot_map:
        slot_pred = slot_map[normalized_start]
        status_note = ""
    else:
        open_mins = _parse_hhmm_minutes(facility.get("opening_time"), 6 * 60)
        close_mins = _parse_hhmm_minutes(facility.get("closing_time"), 21 * 60)
        step_mins = max(15, int(facility.get("slot_duration_minutes") or 60))
        if start_mins < open_mins or start_mins + step_mins > close_mins:
            slot_pred = 0.0
            status_note = (
                f"{normalized_start} is outside operating hours "
                f"({facility.get('opening_time')} – {facility.get('closing_time')})."
            )
        else:
            model_hr = _slot_model_hour(start_mins)
            single_feature = [
                {
                    "facility_id": str(facility["id"]),
                    "facility_type": str(facility["type"]),
                    "sport": str(facility["sport"]).strip().title(),
                    "location": str(facility["location"]).strip(),
                    "day_of_week": dow,
                    "is_weekend": is_wknd,
                    "hour_of_day": model_hr,
                    "duration_minutes": step_mins,
                    "hourly_rate": int(facility["price"]),
                }
            ]
            slot_pred = round(float(_predict_rows(pipeline, single_feature)[0]), 2)
            status_note = ""

    demand_level = classify_demand_level(slot_pred)

    return {
        "facility_id": facility["id"],
        "facility_name": facility["name"],
        "sport": facility["sport"],
        "booking_date": booking_date_str,
        "day_of_week": dow,
        "is_weekend": bool(is_wknd),
        "is_open": True,
        "hour_of_day": _slot_model_hour(start_mins),
        "start_time": normalized_start,
        "predicted_slot_demand": slot_pred,
        "predicted_daily_demand": daily_total,
        "valid_slot_count": len(valid_slots),
        "demand_level": demand_level,
        "thresholds": DEMAND_LEVEL_THRESHOLDS["legend"],
        "status_note": status_note,
        "algorithm": artifact["algorithm"],
    }


def generate_forecast_bundle(
    artifact: dict[str, Any],
    facilities: list[dict[str, Any]],
    all_platform_facilities: list[dict[str, Any]],
    target_facility_id: Optional[int] = None,
    days: int = 7,
    scope_label: Optional[str] = None,
) -> dict[str, Any]:
    pipeline: Optional[Pipeline] = artifact.get("pipeline")
    if pipeline is None:
        raise ValueError("Trained model pipeline is not available.")

    selected_facilities = (
        [f for f in facilities if f["id"] == target_facility_id]
        if target_facility_id is not None
        else facilities
    )

    # Forecast strictly the next N upcoming days starting tomorrow
    start_day = date.today() + timedelta(days=1)
    seven_day_forecast: list[dict[str, Any]] = []
    hourly_accumulator: dict[str, list[float]] = {}
    is_single_facility = len(selected_facilities) == 1

    for offset in range(days):
        d = start_day + timedelta(days=offset)
        d_str = d.isoformat()
        dow = d.strftime("%a")
        is_wknd = 1 if dow in ("Sat", "Sun") else 0

        day_slots: list[dict[str, Any]] = []
        for fac in selected_facilities:
            day_slots.extend(build_facility_slots_for_date(fac, d))

        if day_slots:
            feature_rows = [s["features"] for s in day_slots]
            preds = _predict_rows(pipeline, feature_rows)
            day_total = round(float(np.sum(preds)), 2)
            for idx, slot_info in enumerate(day_slots):
                bucket_key = (
                    slot_info["start_time"]
                    if is_single_facility
                    else f"{slot_info['hour_bucket']:02d}:00"
                )
                hourly_accumulator.setdefault(bucket_key, []).append(
                    float(preds[idx])
                )
        else:
            day_total = 0.0

        seven_day_forecast.append(
            {
                "date": d_str,
                "day": dow,
                "is_weekend": bool(is_wknd),
                "is_open": len(day_slots) > 0,
                "valid_slot_count": len(day_slots),
                "predicted_demand": day_total,
            }
        )

    hourly_forecast = [
        {
            "hour": int(label.split(":")[0]),
            "time_label": label,
            "predicted_demand": round(float(np.mean(vals)), 2),
            "demand_level": classify_demand_level(round(float(np.mean(vals)), 2)),
            "sample_slots_count": len(vals),
        }
        for label, vals in sorted(hourly_accumulator.items())
    ]

    sorted_by_demand = sorted(
        hourly_forecast, key=lambda x: x["predicted_demand"], reverse=True
    )
    peak_hours = sorted_by_demand[:3]
    low_demand_hours = sorted(
        hourly_forecast, key=lambda x: x["predicted_demand"]
    )[:3]

    # Platform-wide Sports Demand Comparison:
    # Evaluates EVERY listed platform facility per sport over the next 7 upcoming days
    # and reports average 7-day expected bookings per facility (consistent across sports).
    sport_groups: dict[str, list[dict[str, Any]]] = {}
    for fac in all_platform_facilities:
        sport_key = str(fac["sport"]).strip().title()
        sport_groups.setdefault(sport_key, []).append(fac)

    sports_comparison: list[dict[str, Any]] = []
    for sport_name, sport_facs in sorted(sport_groups.items()):
        facility_weekly_totals: list[float] = []
        all_sport_slot_preds: list[float] = []

        for fac in sport_facs:
            fac_rows: list[dict[str, Any]] = []
            for offset in range(days):
                d = start_day + timedelta(days=offset)
                fac_slots = build_facility_slots_for_date(fac, d)
                fac_rows.extend([s["features"] for s in fac_slots])

            if fac_rows:
                fac_preds = _predict_rows(pipeline, fac_rows)
                facility_weekly_totals.append(float(np.sum(fac_preds)))
                all_sport_slot_preds.extend(fac_preds.tolist())
            else:
                facility_weekly_totals.append(0.0)

        total_platform_weekly = round(float(sum(facility_weekly_totals)), 2)
        avg_weekly_per_fac = round(
            total_platform_weekly / max(1, len(sport_facs)), 2
        )
        avg_slot_demand = (
            round(float(np.mean(all_sport_slot_preds)), 2)
            if all_sport_slot_preds
            else 0.0
        )

        sports_comparison.append(
            {
                "sport": sport_name,
                "facility_count": len(sport_facs),
                "predicted_avg_weekly_per_facility": avg_weekly_per_fac,
                "predicted_total_weekly_platform": total_platform_weekly,
                "predicted_avg_slot_demand": avg_slot_demand,
            }
        )

    sports_comparison.sort(
        key=lambda x: x["predicted_avg_weekly_per_facility"], reverse=True
    )

    resolved_scope = (
        selected_facilities[0]["name"]
        if target_facility_id is not None and selected_facilities
        else (scope_label or "All Owned Facilities")
    )

    return {
        "algorithm": artifact["algorithm"],
        "facility_scope": resolved_scope,
        "forecast_start_date": seven_day_forecast[0]["date"] if seven_day_forecast else "",
        "forecast_end_date": seven_day_forecast[-1]["date"] if seven_day_forecast else "",
        "thresholds": DEMAND_LEVEL_THRESHOLDS["legend"],
        "seven_day_forecast": seven_day_forecast,
        "hourly_forecast": hourly_forecast,
        "peak_hours": peak_hours,
        "low_demand_hours": low_demand_hours,
        "sports_comparison": sports_comparison,
    }
