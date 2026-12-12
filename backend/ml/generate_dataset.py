import csv
from datetime import date, timedelta
from pathlib import Path
import random

ML_DIR = Path(__file__).resolve().parent
HISTORICAL_CSV_PATH = ML_DIR / "historical_bookings.csv"

# Representative historical facility profiles matching PlaySpace venue types & sports.
# Synthetic records generated here are always tagged data_source="synthetic_historical_sample".
HISTORICAL_FACILITY_PROFILES = [
    {
        "facility_id": 1,
        "facility_type": "Government",
        "sport": "Football",
        "location": "Central Bengaluru",
        "hourly_rate": 500,
        "duration_minutes": 60,
        "open_hour": 6,
        "close_hour": 21,
        "max_units": 3,
        "base_demand": 0.72,
    },
    {
        "facility_id": 2,
        "facility_type": "Community",
        "sport": "Badminton",
        "location": "Whitefield",
        "hourly_rate": 200,
        "duration_minutes": 60,
        "open_hour": 6,
        "close_hour": 22,
        "max_units": 4,
        "base_demand": 1.02,
    },
    {
        "facility_id": 3,
        "facility_type": "Private",
        "sport": "Tennis",
        "location": "Indiranagar",
        "hourly_rate": 800,
        "duration_minutes": 60,
        "open_hour": 6,
        "close_hour": 22,
        "max_units": 3,
        "base_demand": 0.58,
    },
    {
        "facility_id": 4,
        "facility_type": "Government",
        "sport": "Cricket",
        "location": "Jayanagar",
        "hourly_rate": 600,
        "duration_minutes": 90,
        "open_hour": 6,
        "close_hour": 18,
        "max_units": 3,
        "base_demand": 0.70,
    },
    {
        "facility_id": 5,
        "facility_type": "Community",
        "sport": "Basketball",
        "location": "Koramangala",
        "hourly_rate": 400,
        "duration_minutes": 60,
        "open_hour": 6,
        "close_hour": 21,
        "max_units": 3,
        "base_demand": 0.78,
    },
]


def _hour_multiplier(hour: int, sport: str) -> float:
    if 6 <= hour <= 8:
        return 1.45
    if 9 <= hour <= 11:
        return 0.75
    if 12 <= hour <= 15:
        # Outdoor midday cricket/football drops sharply
        return 0.25 if sport in ("Football", "Cricket") else 0.40
    if 16 <= hour <= 17:
        return 1.15
    if 18 <= hour <= 20:
        return 1.85
    return 1.10


def generate_historical_csv(
    output_path: Path = HISTORICAL_CSV_PATH,
    start_date: date = date(2026, 11, 5),
    num_days: int = 25,
    seed: int = 42,
) -> Path:
    """
    Generate realistic synthetic historical booking records for ML model training.
    Writes individual booking events clearly labelled data_source='synthetic_historical_sample'.
    """
    rng = random.Random(seed)
    rows: list[dict] = []
    record_idx = 1

    for day_offset in range(num_days):
        current_date = start_date + timedelta(days=day_offset)
        date_str = current_date.isoformat()
        day_of_week = current_date.strftime("%a")
        is_weekend = 1 if day_of_week in ("Sat", "Sun") else 0
        weekend_boost = 1.45 if is_weekend else 1.0

        # Slight upward seasonal progression across months (Sep -> Nov)
        trend_boost = 1.0 + (day_offset / num_days) * 0.12

        for fac in HISTORICAL_FACILITY_PROFILES:
            for hour in range(fac["open_hour"], fac["close_hour"]):
                expected_intensity = (
                    fac["base_demand"]
                    * _hour_multiplier(hour, fac["sport"])
                    * weekend_boost
                    * trend_boost
                )
                # Poisson-like count bounded by venue capacity units
                raw_bookings = 0
                for _ in range(fac["max_units"]):
                    prob = min(0.92, expected_intensity / fac["max_units"])
                    if rng.random() < prob:
                        raw_bookings += 1

                for _ in range(raw_bookings):
                    status_roll = rng.random()
                    if status_roll < 0.82:
                        booking_status = "confirmed"
                    elif status_roll < 0.89:
                        booking_status = "pending"
                    elif status_roll < 0.96:
                        booking_status = "cancelled"
                    else:
                        booking_status = "rejected"

                    rows.append(
                        {
                            "record_id": f"HIST-{record_idx:05d}",
                            "data_source": "synthetic_historical_sample",
                            "facility_id": fac["facility_id"],
                            "facility_type": fac["facility_type"],
                            "sport": fac["sport"],
                            "location": fac["location"],
                            "booking_date": date_str,
                            "day_of_week": day_of_week,
                            "is_weekend": is_weekend,
                            "hour_of_day": hour,
                            "duration_minutes": fac["duration_minutes"],
                            "hourly_rate": fac["hourly_rate"],
                            "booking_status": booking_status,
                        }
                    )
                    record_idx += 1

    output_path.parent.mkdir(parents=True, exist_ok=True)
    fieldnames = [
        "record_id",
        "data_source",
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
        "booking_status",
    ]
    with output_path.open("w", newline="", encoding="utf-8") as fh:
        writer = csv.DictWriter(fh, fieldnames=fieldnames)
        writer.writeheader()
        writer.writerows(rows)

    return output_path


if __name__ == "__main__":
    path = generate_historical_csv()
    with path.open("r", encoding="utf-8") as fh:
        total = sum(1 for _ in fh) - 1
    print(f"Generated {total} synthetic historical booking records at {path}")
