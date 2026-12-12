import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import {
  Activity,
  BarChart3,
  BrainCircuit,
  Building2,
  CalendarDays,
  Check,
  CheckCircle2,
  Clock,
  Database,
  Edit3,
  Lock,
  Mail,
  Phone,
  Plus,
  RefreshCw,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Users,
  Wallet,
  X,
} from "lucide-react";
import {
  fetchMlForecast,
  fetchMlModelStatus,
  fetchOwnerAnalytics,
  fetchOwnerBookings,
  markVenuePaymentReceived,
  predictCustomDemand,
  retrainMlModel,
  updateOwnerBookingStatus,
} from "../api/bookings";
import { fetchFacilities, fetchOwnerFacilities } from "../api/facilities";
import { useAuth } from "../context/AuthContext";
import type {
  Booking,
  Facility,
  MlCustomPredictionResponse,
  MlForecastResponse,
  MlModelStatusResponse,
  OwnerAnalyticsResponse,
} from "../types/facility";

type OwnerWorkspaceTab = "bookings" | "facilities" | "analytics";

const STATUS_TABS = [
  { key: "all", label: "All Requests" },
  { key: "pending", label: "Pending" },
  { key: "confirmed", label: "Confirmed" },
  { key: "rejected", label: "Rejected" },
  { key: "cancelled", label: "Cancelled" },
] as const;

function buildFacilitySlotOptions(facility: Facility | undefined): string[] {
  const parseMins = (hhmm: string | undefined, fallback: number): number => {
    if (!hhmm || !hhmm.includes(":")) return fallback;
    const [h, m] = hhmm.split(":").map(Number);
    return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : fallback;
  };

  const openMins = parseMins(facility?.opening_time, 6 * 60);
  const closeMins = parseMins(facility?.closing_time, 21 * 60);
  const step = Math.max(15, facility?.slot_duration_minutes || 60);
  const options: string[] = [];

  for (let cur = openMins; cur + step <= closeMins; cur += step) {
    const h = String(Math.floor(cur / 60)).padStart(2, "0");
    const m = String(cur % 60).padStart(2, "0");
    options.push(`${h}:${m}`);
  }
  return options.length > 0 ? options : ["18:00"];
}

function getTomorrowIso(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return d.toISOString().slice(0, 10);
}

export function OwnerDashboardPage() {
  const { user, token, isInitializing } = useAuth();

  const [workspaceTab, setWorkspaceTab] =
    useState<OwnerWorkspaceTab>("bookings");
  const [facilities, setFacilities] = useState<Facility[]>([]);
  const [platformFacilities, setPlatformFacilities] = useState<Facility[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [analytics, setAnalytics] = useState<OwnerAnalyticsResponse | null>(
    null
  );
  const [mlStatus, setMlStatus] = useState<MlModelStatusResponse | null>(null);
  const [mlForecast, setMlForecast] = useState<MlForecastResponse | null>(null);
  const [forecastFacilityId, setForecastFacilityId] = useState<number | null>(
    null
  );

  // Custom Demand Predictor inputs
  const [predFacilityIdInput, setPredFacilityIdInput] = useState<number | null>(
    null
  );
  const [predDate, setPredDate] = useState<string>(getTomorrowIso);
  const [predTime, setPredTime] = useState<string>("18:00");
  const [predResult, setPredResult] =
    useState<MlCustomPredictionResponse | null>(null);
  const [predError, setPredError] = useState("");
  const [predicting, setPredicting] = useState(false);
  const [retraining, setRetraining] = useState(false);

  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [loading, setLoading] = useState(
    Boolean(token && user?.role === "owner")
  );
  const [error, setError] = useState("");
  const [actionMessage, setActionMessage] = useState("");
  const [busyId, setBusyId] = useState<number | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    if (!token || user?.role !== "owner") {
      return;
    }

    const controller = new AbortController();

    async function loadOwnerData() {
      try {
        setLoading(true);
        setError("");
        const [
          facRes,
          allFacRes,
          bookRes,
          analyticsRes,
          mlStatusRes,
          mlForecastRes,
        ] = await Promise.all([
          fetchOwnerFacilities(token!, controller.signal),
          fetchFacilities("", "All Facilities", controller.signal),
          fetchOwnerBookings("all", token!, controller.signal),
          fetchOwnerAnalytics(token!, controller.signal),
          fetchMlModelStatus(token!, controller.signal),
          fetchMlForecast(token!, forecastFacilityId, controller.signal),
        ]);
        setFacilities(facRes.facilities);
        setPlatformFacilities(allFacRes.facilities);
        setBookings(bookRes.bookings);
        setAnalytics(analyticsRes);
        setMlStatus(mlStatusRes);
        setMlForecast(mlForecastRes);
      } catch (err) {
        if (err instanceof Error && err.name !== "AbortError") {
          setError(err.message || "Unable to load Owner Dashboard.");
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }

    loadOwnerData();

    return () => controller.abort();
  }, [token, user, refreshKey, forecastFacilityId]);

  const selectableFacilities =
    facilities.length > 0
      ? facilities
      : platformFacilities.filter((f) => f.owner_user_id == null);

  const activePredFacilityId =
    predFacilityIdInput ?? selectableFacilities[0]?.id ?? null;
  const activePredFacility = selectableFacilities.find(
    (f) => f.id === activePredFacilityId
  );
  const predictorSlotOptions = buildFacilitySlotOptions(activePredFacility);
  const effectivePredTime = predictorSlotOptions.includes(predTime)
    ? predTime
    : predictorSlotOptions[0];

  async function handleStatusAction(
    bookingId: number,
    nextStatus: "confirmed" | "rejected" | "cancelled"
  ) {
    if (!token) {
      return;
    }
    try {
      setBusyId(bookingId);
      setError("");
      const note =
        nextStatus === "confirmed"
          ? "Approved by facility owner."
          : nextStatus === "rejected"
          ? "Request declined by facility owner."
          : "Cancelled by facility owner.";
      const res = await updateOwnerBookingStatus(
        bookingId,
        nextStatus,
        note,
        token
      );
      setBookings((prev) =>
        prev.map((item) => (item.id === bookingId ? res.booking : item))
      );
      setActionMessage(
        `Booking ${res.booking.booking_ref} marked as ${nextStatus}.`
      );
      Promise.all([
        fetchOwnerAnalytics(token),
        fetchMlModelStatus(token),
      ])
        .then(([anRes, stRes]) => {
          setAnalytics(anRes);
          setMlStatus(stRes);
        })
        .catch(() => {});
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to update booking status."
      );
    } finally {
      setBusyId(null);
    }
  }

  async function handleMarkVenuePaid(bookingId: number) {
    if (!token) {
      return;
    }
    try {
      setBusyId(bookingId);
      setError("");
      const res = await markVenuePaymentReceived(bookingId, token);
      setBookings((prev) =>
        prev.map((item) => (item.id === bookingId ? res.booking : item))
      );
      setActionMessage(
        `Payment received recorded for ${res.booking.booking_ref}.`
      );
      fetchOwnerAnalytics(token)
        .then(setAnalytics)
        .catch(() => {});
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to mark payment received."
      );
    } finally {
      setBusyId(null);
    }
  }

  async function handleRetrainModel() {
    if (!token) {
      return;
    }
    try {
      setRetraining(true);
      setError("");
      const updatedStatus = await retrainMlModel(token);
      setMlStatus(updatedStatus);
      const updatedForecast = await fetchMlForecast(token, forecastFacilityId);
      setMlForecast(updatedForecast);
      setActionMessage(
        `Model retrained (${updatedStatus.split.train_size} train / ${updatedStatus.split.test_size} test observations).`
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to retrain ML model."
      );
    } finally {
      setRetraining(false);
    }
  }

  async function handleCustomPredict(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!token || !activePredFacilityId) {
      setPredError("Please select a facility to predict demand.");
      return;
    }
    try {
      setPredicting(true);
      setPredError("");
      const res = await predictCustomDemand(
        {
          facility_id: activePredFacilityId,
          booking_date: predDate,
          start_time: effectivePredTime,
        },
        token
      );
      setPredResult(res);
    } catch (err) {
      setPredError(
        err instanceof Error ? err.message : "Prediction request failed."
      );
    } finally {
      setPredicting(false);
    }
  }

  if (isInitializing) {
    return (
      <div className="page-container">
        <p className="loading-message">Loading dashboard...</p>
      </div>
    );
  }

  if (!user || user.role !== "owner") {
    return (
      <div className="page-container">
        <div className="no-results details-state-box">
          <Lock size={34} />
          <h2>Owner Dashboard Access</h2>
          <p>
            Sign in with a Facility Owner account to manage your registered
            facilities, approve bookings, and view analytics.
          </p>
          <div className="details-error-actions">
            <Link to="/login" className="btn-primary-link">
              Log In
            </Link>
            <Link to="/signup?role=owner" className="btn-secondary-link">
              Create Owner Account
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const filteredBookings =
    statusFilter === "all"
      ? bookings
      : bookings.filter((b) => b.booking_status === statusFilter);

  const pendingCount = bookings.filter(
    (b) => b.booking_status === "pending"
  ).length;
  const confirmedCount = bookings.filter(
    (b) => b.booking_status === "confirmed"
  ).length;
  const collectedRevenue = analytics?.summary.collected_revenue_inr ?? 0;
  const pendingRevenue = analytics?.summary.pending_revenue_inr ?? 0;

  const maxDayBookings = Math.max(
    1,
    ...(analytics?.by_day_of_week.map((d) => d.bookings) || [1])
  );
  const maxSevenDayPred = Math.max(
    0.1,
    ...(mlForecast?.seven_day_forecast.map((d) => d.predicted_demand) || [1])
  );
  const maxHourlyPred = Math.max(
    0.1,
    ...(mlForecast?.hourly_forecast.map((h) => h.predicted_demand) || [1])
  );
  const maxSportPred = Math.max(
    0.1,
    ...(mlForecast?.sports_comparison.map(
      (s) => s.predicted_avg_weekly_per_facility
    ) || [1])
  );

  const rawRecs = mlStatus?.dataset_summary.raw_records;
  const aggObs = mlStatus?.dataset_summary.aggregated_observations;
  const actualSharePct =
    aggObs && aggObs.total_observations > 0
      ? Math.round(
          (aggObs.actual_live_observations / aggObs.total_observations) * 100
        )
      : 0;
  const syntheticSharePct = 100 - actualSharePct;

  return (
    <div className="page-container">
      <section className="page-hero">
        <div className="page-hero-top">
          <div>
            <span className="section-eyebrow">FACILITY OWNER DASHBOARD</span>
            <h1>
              Manage venues, bookings & <span>AI demand predictions</span>
            </h1>
            <p>
              Control your registered facilities, review booking requests and
              venue payments, and explore Scikit-learn demand forecasts trained
              on historical and live PlaySpace data.
            </p>
          </div>
          <div className="hero-actions-inline">
            <button
              type="button"
              className="btn-secondary-link"
              onClick={() => setRefreshKey((k) => k + 1)}
            >
              <RefreshCw size={15} />
              <span>Refresh</span>
            </button>
            <Link to="/register-facility" className="btn-primary-link">
              <Plus size={16} />
              <span>Add New Facility</span>
            </Link>
          </div>
        </div>
      </section>

      {actionMessage && (
        <div className="status-banner success explore-banner" role="status">
          <CheckCircle2 size={18} />
          <span>{actionMessage}</span>
          <button
            type="button"
            className="banner-close-btn"
            aria-label="Dismiss notification"
            onClick={() => setActionMessage("")}
          >
            <X size={16} />
          </button>
        </div>
      )}

      {error && <p className="form-error-text explore-banner">{error}</p>}

      {/* Top KPI Cards */}
      <section className="owner-stats-grid">
        <div className="owner-stat-card">
          <small>Your Facilities</small>
          <strong>{facilities.length}</strong>
        </div>
        <div className="owner-stat-card">
          <small>Pending Requests</small>
          <strong>{pendingCount}</strong>
        </div>
        <div className="owner-stat-card">
          <small>Confirmed Bookings</small>
          <strong>{confirmedCount}</strong>
        </div>
        <div className="owner-stat-card">
          <small>Revenue Collected</small>
          <strong>₹{collectedRevenue}</strong>
          <span className="stat-subtext">₹{pendingRevenue} pending</span>
        </div>
      </section>

      {/* Unified Owner Workspace Tabs */}
      <div
        className="dashboard-tabs-bar"
        role="tablist"
        aria-label="Owner dashboard sections"
      >
        <button
          type="button"
          role="tab"
          aria-selected={workspaceTab === "bookings"}
          className={`filter-chip dashboard-tab-btn ${
            workspaceTab === "bookings" ? "selected" : ""
          }`}
          onClick={() => setWorkspaceTab("bookings")}
        >
          <CalendarDays size={15} />
          <span>Booking Management ({bookings.length})</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={workspaceTab === "facilities"}
          className={`filter-chip dashboard-tab-btn ${
            workspaceTab === "facilities" ? "selected" : ""
          }`}
          onClick={() => setWorkspaceTab("facilities")}
        >
          <Building2 size={15} />
          <span>Facility Management ({facilities.length})</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={workspaceTab === "analytics"}
          className={`filter-chip dashboard-tab-btn ${
            workspaceTab === "analytics" ? "selected" : ""
          }`}
          onClick={() => setWorkspaceTab("analytics")}
        >
          <BarChart3 size={15} />
          <span>Analytics & Predictions</span>
        </button>
      </div>

      {loading ? (
        <p className="loading-message">
          Loading facilities, bookings, and ML demand forecasts...
        </p>
      ) : workspaceTab === "facilities" ? (
        <section className="dashboard-section">
          <div className="dashboard-section-head">
            <h2>Facility Management</h2>
            <Link to="/register-facility" className="btn-primary-link">
              <Plus size={15} />
              <span>Register Facility</span>
            </Link>
          </div>

          {facilities.length === 0 ? (
            <div className="empty-dashboard-box">
              <Building2 size={28} />
              <p>You have not registered any facilities yet.</p>
              <Link to="/register-facility" className="btn-primary-link">
                Register Your First Facility
              </Link>
            </div>
          ) : (
            <div className="owner-facilities-grid">
              {facilities.map((fac) => (
                <article key={fac.id} className="owner-facility-card">
                  <div className="owner-fac-head">
                    <span className="details-type-pill">{fac.type}</span>
                    <span className="details-sport-pill">{fac.sport}</span>
                  </div>
                  <h3>{fac.name}</h3>
                  <p className="owner-fac-meta">
                    {fac.location} · ₹{fac.price}/hr · {fac.timings}
                  </p>
                  <p className="owner-fac-meta">
                    Slot length: {fac.slot_duration_minutes || 60} mins ·{" "}
                    {fac.amenities?.length || 0} amenities ·{" "}
                    {fac.rules?.length || 0} rules
                  </p>
                  <div className="owner-fac-actions">
                    <Link
                      to={`/facilities/${fac.id}`}
                      className="btn-secondary-link"
                    >
                      View
                    </Link>
                    <Link
                      to={`/facilities/${fac.id}/edit`}
                      className="btn-primary-link"
                    >
                      <Edit3 size={14} />
                      <span>Edit Facility</span>
                    </Link>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      ) : workspaceTab === "analytics" ? (
        <section className="dashboard-section analytics-workspace">
          {/* PART A: ACTUAL LIVE DATABASE ANALYTICS */}
          <div className="dashboard-section-head">
            <div>
              <h2>Actual Live Booking Analytics</h2>
              <p className="form-section-help">
                Computed directly from your confirmed and active bookings in{" "}
                <code>playspace.db</code>.
              </p>
            </div>
            <span className="data-origin-badge actual">
              <Database size={14} />
              <span>Actual Live SQLite Data</span>
            </span>
          </div>

          {analytics && (
            <div className="analytics-two-col">
              <div className="analytics-panel">
                <h3>
                  <TrendingUp size={17} /> Actual Facility Performance
                </h3>
                {analytics.by_facility.length === 0 ? (
                  <p className="empty-relation-note">
                    Register a facility to start tracking actual booking volume
                    and revenue.
                  </p>
                ) : (
                  <div className="analytics-table-list">
                    {analytics.by_facility.map((item) => (
                      <div
                        key={item.facility_id}
                        className="analytics-list-row"
                      >
                        <div>
                          <strong>{item.facility_name}</strong>
                          <small>
                            {item.sport} · {item.confirmed_bookings} confirmed
                            of {item.total_bookings} bookings
                          </small>
                        </div>
                        <strong className="analytics-amount">
                          ₹{item.collected_revenue_inr}
                        </strong>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="analytics-panel">
                <h3>
                  <BarChart3 size={17} /> Actual Weekly Distribution
                </h3>
                <div className="day-bars-list">
                  {analytics.by_day_of_week.map((entry) => {
                    const pct = Math.round(
                      (entry.bookings / maxDayBookings) * 100
                    );
                    return (
                      <div key={entry.day} className="day-bar-row">
                        <span className="day-bar-label">{entry.day}</span>
                        <div className="day-bar-track">
                          <div
                            className="day-bar-fill"
                            style={{
                              width: `${
                                entry.bookings > 0 ? Math.max(pct, 10) : 0
                              }%`,
                            }}
                          />
                        </div>
                        <strong className="day-bar-count">
                          {entry.bookings}
                        </strong>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* PART B: ML DATASET COMPOSITION & MODEL EVALUATION */}
          {mlStatus && (
            <div className="ml-section-card">
              <div className="ml-readiness-head">
                <div>
                  <span className="data-origin-badge hybrid">
                    <BrainCircuit size={14} />
                    <span>
                      ML Training & Evaluation · {mlStatus.algorithm}
                    </span>
                  </span>
                  <h3>Dataset Composition & Model Performance</h3>
                  <p>{mlStatus.message}</p>
                </div>

                <div className="ml-action-controls">
                  <button
                    type="button"
                    className="btn-primary-link"
                    onClick={handleRetrainModel}
                    disabled={retraining}
                  >
                    <RefreshCw size={15} />
                    <span>
                      {retraining
                        ? "Retraining Model..."
                        : "Retrain Model"}
                    </span>
                  </button>
                  {mlStatus.new_bookings_since_training > 0 && (
                    <span className="retrain-hint-pill">
                      +{mlStatus.new_bookings_since_training} new live{" "}
                      {mlStatus.new_bookings_since_training === 1
                        ? "booking"
                        : "bookings"}{" "}
                      ready for retraining
                    </span>
                  )}
                </div>
              </div>

              {/* Dataset Source Breakdown */}
              <div className="ml-dataset-grid">
                <div className="ml-stat-box">
                  <small>Total Raw Booking Records</small>
                  <strong>{rawRecs?.combined_raw_total ?? 0}</strong>
                  <span>
                    {rawRecs?.actual_live_total ?? 0} actual DB +{" "}
                    {rawRecs?.synthetic_historical_total ?? 0} synthetic CSV
                  </span>
                </div>

                <div className="ml-stat-box">
                  <small>Actual Live DB Statuses</small>
                  <strong>
                    {rawRecs?.actual_live_statuses.confirmed ?? 0} confirmed
                  </strong>
                  <span>
                    {rawRecs?.actual_live_statuses.pending ?? 0} pending ·{" "}
                    {rawRecs?.actual_live_statuses.rejected ?? 0} rejected ·{" "}
                    {rawRecs?.actual_live_statuses.cancelled ?? 0} cancelled
                  </span>
                </div>

                <div className="ml-stat-box">
                  <small>Aggregated Slot Observations</small>
                  <strong>{aggObs?.total_observations ?? 0}</strong>
                  <span>
                    {mlStatus.split.train_size} train /{" "}
                    {mlStatus.split.test_size} test (80/20 time-split)
                  </span>
                </div>

                <div className="ml-stat-box">
                  <small>Algorithm & Training Status</small>
                  <strong>{mlStatus.algorithm}</strong>
                  <span>
                    Status: {mlStatus.status} ·{" "}
                    {new Date(mlStatus.trained_at).toLocaleString()}
                  </span>
                </div>
              </div>

              {/* Composition Progress Bar */}
              <div className="composition-bar-wrap">
                <div className="composition-labels">
                  <span>
                    <span className="dot actual" /> Actual SQLite Observations:{" "}
                    <strong>{aggObs?.actual_live_observations ?? 0}</strong> (
                    {actualSharePct}%)
                  </span>
                  <span>
                    <span className="dot synthetic" /> Synthetic Historical
                    Sample Observations:{" "}
                    <strong>
                      {aggObs?.synthetic_historical_observations ?? 0}
                    </strong>{" "}
                    ({syntheticSharePct}%)
                  </span>
                </div>
                <div className="composition-track">
                  <div
                    className="composition-actual"
                    style={{ width: `${Math.max(actualSharePct, 2)}%` }}
                  />
                </div>
                <small className="composition-footnote">
                  Synthetic historical records (<code>historical_bookings.csv</code>)
                  are explicitly separated from actual customer bookings (
                  <code>playspace.db</code>). Rejected and cancelled records are
                  excluded from completed demand counts.
                </small>
              </div>

              {/* Genuine Evaluation Metrics: MAE, RMSE, R2 */}
              {mlStatus.metrics ? (
                <div className="ml-metrics-grid">
                  <div className="ml-metric-card">
                    <small>MAE (Mean Absolute Error)</small>
                    <strong>{mlStatus.metrics.mae}</strong>
                    <span>Avg slot count error on unseen test dates</span>
                  </div>
                  <div className="ml-metric-card">
                    <small>RMSE (Root Mean Squared Error)</small>
                    <strong>{mlStatus.metrics.rmse}</strong>
                    <span>
                      Test range: {mlStatus.split.test_date_range}
                    </span>
                  </div>
                  <div className="ml-metric-card">
                    <small>R² Score (Variance Explained)</small>
                    <strong>{mlStatus.metrics.r2}</strong>
                    <span>
                      Evaluated on {mlStatus.split.test_size} chronological
                      holdout rows
                    </span>
                  </div>
                </div>
              ) : (
                <div className="gateway-disabled-notice">
                  <Activity size={16} />
                  <span>
                    Evaluation metrics could not be reliably computed because
                    the chronological test set lacked sufficient variance or
                    records.
                  </span>
                </div>
              )}
            </div>
          )}

          {/* PART C: MODEL-GENERATED FORECASTS & INSIGHTS */}
          {mlForecast && (
            <>
              <div className="dashboard-section-head">
                <div>
                  <h2>Demand Forecasts & Peak-Hour Predictions</h2>
                  <p className="form-section-help">
                    Upcoming 7-day window (
                    <strong>
                      {mlForecast.forecast_start_date} to{" "}
                      {mlForecast.forecast_end_date}
                    </strong>
                    , starting tomorrow) generated by{" "}
                    <code>{mlForecast.algorithm}</code> for{" "}
                    <strong>{mlForecast.facility_scope}</strong>.
                  </p>
                </div>

                <div className="forecast-filter-box">
                  <label htmlFor="forecast-facility-select">Scope:</label>
                  <select
                    id="forecast-facility-select"
                    value={forecastFacilityId ?? ""}
                    onChange={(e) =>
                      setForecastFacilityId(
                        e.target.value ? Number(e.target.value) : null
                      )
                    }
                  >
                    <option value="">
                      {facilities.length > 0
                        ? "All My Facilities"
                        : "Platform Sample Facilities"}
                    </option>
                    {selectableFacilities.map((fac) => (
                      <option key={fac.id} value={fac.id}>
                        {fac.name} ({fac.sport})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="ml-explanation-box">
                <p>
                  Predictions represent statistical expected booking counts
                  generated by the Random Forest model. Decimal values are
                  estimates, not fractional actual bookings.
                </p>
                <span>
                  <strong>Daily Total Expected Bookings</strong> = sum across
                  valid operating slots on open days ·{" "}
                  <strong>Hourly Expected Bookings</strong> = average expected
                  bookings per valid open slot across the 7 upcoming days.
                </span>
              </div>

              {/* 7-Day Forecast + Time-Slot Demand */}
              <div className="analytics-two-col">
                <div className="analytics-panel">
                  <div className="panel-title-row">
                    <h3>
                      <CalendarDays size={17} /> 7-Day Booking Demand Forecast
                    </h3>
                    <span className="data-origin-badge predicted">
                      Daily Total Expected Bookings
                    </span>
                  </div>
                  <p className="panel-micro-caption">
                    Summed across valid operating slots ({mlForecast.facility_scope}
                    ). Closed days report 0.
                  </p>
                  <div className="day-bars-list">
                    {mlForecast.seven_day_forecast.map((entry) => {
                      const pct = Math.round(
                        (entry.predicted_demand / maxSevenDayPred) * 100
                      );
                      return (
                        <div key={entry.date} className="forecast-bar-row">
                          <span className="forecast-date-label">
                            <strong>{entry.day}</strong>
                            <small>{entry.date.slice(5)}</small>
                          </span>
                          <div className="day-bar-track">
                            <div
                              className="day-bar-fill predicted"
                              style={{
                                width: `${
                                  entry.is_open ? Math.max(pct, 8) : 0
                                }%`,
                              }}
                            />
                          </div>
                          <strong className="forecast-val-count">
                            {entry.is_open
                              ? entry.predicted_demand
                              : "Closed (0)"}
                          </strong>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="analytics-panel">
                  <div className="panel-title-row">
                    <h3>
                      <Clock size={17} /> Predicted Demand by Time Slot
                    </h3>
                    <span className="data-origin-badge predicted">
                      Avg Expected Bookings / Slot
                    </span>
                  </div>
                  <p className="panel-micro-caption">
                    Average expected bookings per valid operating slot across
                    open days ({mlForecast.facility_scope}).
                  </p>
                  <div className="day-bars-list hourly-scroll">
                    {mlForecast.hourly_forecast.map((slot) => {
                      const pct = Math.round(
                        (slot.predicted_demand / maxHourlyPred) * 100
                      );
                      return (
                        <div key={slot.time_label} className="forecast-bar-row">
                          <span className="day-bar-label">
                            {slot.time_label}
                          </span>
                          <div className="day-bar-track">
                            <div
                              className="day-bar-fill"
                              style={{ width: `${Math.max(pct, 6)}%` }}
                            />
                          </div>
                          <strong className="forecast-val-count">
                            {slot.predicted_demand}
                          </strong>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Peak & Low-Demand Hours + Sports Comparison */}
              <div className="analytics-two-col">
                <div className="analytics-panel">
                  <h3>
                    <Sparkles size={17} /> Peak & Low-Demand Hours
                  </h3>
                  <p className="panel-micro-caption">
                    Ranked by average expected bookings per open slot across the
                    7-day window ({mlForecast.facility_scope}).
                  </p>
                  <div className="peak-low-columns">
                    <div className="peak-box">
                      <small className="peak-label">
                        <TrendingUp size={13} /> Top Peak Hours
                      </small>
                      {mlForecast.peak_hours.map((h) => (
                        <div key={h.time_label} className="peak-item-row">
                          <span>{h.time_label}</span>
                          <strong>{h.predicted_demand} bookings/slot</strong>
                        </div>
                      ))}
                    </div>

                    <div className="low-box">
                      <small className="low-label">
                        <TrendingDown size={13} /> Low-Demand Hours
                      </small>
                      {mlForecast.low_demand_hours.map((h) => (
                        <div key={h.time_label} className="peak-item-row">
                          <span>{h.time_label}</span>
                          <strong>{h.predicted_demand} bookings/slot</strong>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="analytics-panel">
                  <div className="panel-title-row">
                    <h3>
                      <BarChart3 size={17} /> Platform-Wide Sports Demand
                      Comparison
                    </h3>
                    <span className="data-origin-badge hybrid">
                      All Listed Venues · Avg 7-Day / Facility
                    </span>
                  </div>
                  <p className="panel-micro-caption">
                    Includes all listed PlaySpace venues per sport (unlike the
                    owner/facility charts above). Metric: average 7-day expected
                    bookings per facility.
                  </p>
                  <div className="day-bars-list">
                    {mlForecast.sports_comparison.map((sp) => {
                      const pct = Math.round(
                        (sp.predicted_avg_weekly_per_facility / maxSportPred) *
                          100
                      );
                      return (
                        <div key={sp.sport} className="forecast-bar-row">
                          <span
                            className="sport-bar-label"
                            title={`${sp.facility_count} platform venues · Total platform 7-day demand: ${sp.predicted_total_weekly_platform}`}
                          >
                            {sp.sport} ({sp.facility_count})
                          </span>
                          <div className="day-bar-track">
                            <div
                              className="day-bar-fill predicted"
                              style={{ width: `${Math.max(pct, 8)}%` }}
                            />
                          </div>
                          <strong className="forecast-val-count">
                            {sp.predicted_avg_weekly_per_facility}
                          </strong>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Custom Facility / Date / Time Predictor */}
              <div className="custom-predictor-card">
                <div className="ml-readiness-head">
                  <div>
                    <span className="data-origin-badge predicted">
                      <BrainCircuit size={14} />
                      <span>Interactive Model Inference</span>
                    </span>
                    <h3>Custom Slot Demand Predictor</h3>
                    <p>
                      Select a facility, future date, and valid operating slot
                      to run a prediction using the trained{" "}
                      <code>RandomForestRegressor</code>. Predictions represent
                      statistical expected booking counts generated by the
                      Random Forest model. Decimal values are estimates, not
                      fractional actual bookings.
                    </p>
                  </div>
                </div>

                <form
                  className="predictor-form-grid"
                  onSubmit={handleCustomPredict}
                >
                  <div className="form-field">
                    <label htmlFor="pred-facility">Facility</label>
                    <select
                      id="pred-facility"
                      value={activePredFacilityId ?? ""}
                      onChange={(e) =>
                        setPredFacilityIdInput(
                          e.target.value ? Number(e.target.value) : null
                        )
                      }
                    >
                      {selectableFacilities.map((fac) => (
                        <option key={fac.id} value={fac.id}>
                          {fac.name} · {fac.sport} (₹{fac.price}/hr)
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="form-field">
                    <label htmlFor="pred-date">Date</label>
                    <input
                      id="pred-date"
                      type="date"
                      value={predDate}
                      onChange={(e) => setPredDate(e.target.value)}
                      required
                    />
                  </div>

                  <div className="form-field">
                    <label htmlFor="pred-time">Time Slot</label>
                    <select
                      id="pred-time"
                      value={effectivePredTime}
                      onChange={(e) => setPredTime(e.target.value)}
                    >
                      {predictorSlotOptions.map((hr) => (
                        <option key={hr} value={hr}>
                          {hr}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="predictor-submit-wrap">
                    <button
                      type="submit"
                      className="auth-submit-btn full-width"
                      disabled={predicting || !activePredFacilityId}
                    >
                      <Sparkles size={16} />
                      <span>
                        {predicting ? "Predicting..." : "Predict Demand"}
                      </span>
                    </button>
                  </div>
                </form>

                {/* Standardized Thresholds Legend */}
                <div className="threshold-legend-bar">
                  <strong>Demand Classification Thresholds:</strong>
                  <span className="legend-item">
                    <span className="demand-level-pill low">Low</span>
                    <span>{mlForecast.thresholds.low}</span>
                  </span>
                  <span className="legend-item">
                    <span className="demand-level-pill moderate">Moderate</span>
                    <span>{mlForecast.thresholds.moderate}</span>
                  </span>
                  <span className="legend-item">
                    <span className="demand-level-pill high">High</span>
                    <span>{mlForecast.thresholds.high}</span>
                  </span>
                </div>

                {predError && <p className="form-error-text">{predError}</p>}

                {predResult && (
                  <div className="prediction-result-banner">
                    <div>
                      <small>
                        {predResult.facility_name} ({predResult.sport}) ·{" "}
                        {predResult.booking_date} ({predResult.day_of_week}) at{" "}
                        {predResult.start_time}
                      </small>
                      <h4>
                        Predicted Slot Demand:{" "}
                        <strong>
                          {predResult.predicted_slot_demand} expected bookings
                        </strong>
                      </h4>
                      <span>
                        Daily Total Expected Bookings:{" "}
                        {predResult.predicted_daily_demand} across{" "}
                        {predResult.valid_slot_count} valid slots · Algorithm:{" "}
                        {predResult.algorithm}
                      </span>
                      {predResult.status_note && (
                        <p className="predictor-status-note">
                          {predResult.status_note}
                        </p>
                      )}
                    </div>
                    <span
                      className={`demand-level-pill ${predResult.demand_level.toLowerCase()}`}
                    >
                      {predResult.demand_level} Demand
                    </span>
                  </div>
                )}
              </div>
            </>
          )}
        </section>
      ) : (
        /* Booking Management Tab */
        <section className="dashboard-section">
          <div className="dashboard-section-head">
            <h2>Booking & Payment Management</h2>
            <div className="category-filters explore-filters">
              {STATUS_TABS.map((tab) => (
                <button
                  type="button"
                  key={tab.key}
                  className={`filter-chip ${
                    statusFilter === tab.key ? "selected" : ""
                  }`}
                  onClick={() => setStatusFilter(tab.key)}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {filteredBookings.length === 0 ? (
            <div className="empty-dashboard-box">
              <CalendarDays size={28} />
              <p>
                No bookings found under{" "}
                <strong>
                  {STATUS_TABS.find((t) => t.key === statusFilter)?.label}
                </strong>
                .
              </p>
            </div>
          ) : (
            <div className="bookings-list-grid">
              {filteredBookings.map((booking) => {
                const canMarkVenuePaid =
                  booking.payment_method === "pay_at_venue" &&
                  booking.payment_status === "pending" &&
                  (booking.booking_status === "pending" ||
                    booking.booking_status === "confirmed");

                return (
                  <article key={booking.id} className="booking-history-card">
                    <div className="booking-card-top">
                      <div>
                        <span className="booking-ref-tag">
                          Ref: {booking.booking_ref}
                        </span>
                        <h3>{booking.facility_name}</h3>
                        <p className="booking-meta-sub">
                          <span>
                            {booking.facility_sport} ·{" "}
                            {booking.facility_location}
                          </span>
                        </p>
                      </div>

                      <div className="booking-badges-stack">
                        <span
                          className={`status-pill ${booking.booking_status}`}
                        >
                          Booking: {booking.booking_status}
                        </span>
                        <span
                          className={`status-pill payment-${booking.payment_status}`}
                        >
                          Payment: {booking.payment_status}
                        </span>
                      </div>
                    </div>

                    <div className="owner-player-bar">
                      <span>
                        <Users size={14} />{" "}
                        <strong>{booking.player_name}</strong> (Team of{" "}
                        {booking.team_size})
                      </span>
                      <span>
                        <Phone size={14} /> {booking.player_phone}
                      </span>
                      <span>
                        <Mail size={14} /> {booking.player_email}
                      </span>
                    </div>

                    <div className="booking-details-row">
                      <div>
                        <small>Date</small>
                        <strong>
                          <CalendarDays size={14} /> {booking.booking_date}
                        </strong>
                      </div>
                      <div>
                        <small>Time & Duration</small>
                        <strong>
                          <Clock size={14} /> {booking.time_label} (
                          {booking.duration_minutes} mins)
                        </strong>
                      </div>
                      <div>
                        <small>Payment Method</small>
                        <strong>
                          {booking.payment_method === "pay_at_venue"
                            ? "Pay at Venue"
                            : "Online (Razorpay)"}
                        </strong>
                      </div>
                      <div>
                        <small>Amount</small>
                        <strong>₹{booking.total_amount}</strong>
                      </div>
                    </div>

                    {booking.notes && (
                      <p className="owner-note-banner">
                        <strong>Player Note:</strong> {booking.notes}
                      </p>
                    )}

                    <div className="booking-card-actions">
                      {booking.booking_status === "pending" && (
                        <>
                          <button
                            type="button"
                            className="btn-primary-link"
                            disabled={busyId === booking.id}
                            onClick={() =>
                              handleStatusAction(booking.id, "confirmed")
                            }
                          >
                            <Check size={15} />
                            <span>Accept Booking</span>
                          </button>
                          <button
                            type="button"
                            className="btn-danger-outline"
                            disabled={busyId === booking.id}
                            onClick={() =>
                              handleStatusAction(booking.id, "rejected")
                            }
                          >
                            <X size={15} />
                            <span>Reject</span>
                          </button>
                        </>
                      )}

                      {booking.booking_status === "confirmed" && (
                        <button
                          type="button"
                          className="btn-danger-outline"
                          disabled={busyId === booking.id}
                          onClick={() =>
                            handleStatusAction(booking.id, "cancelled")
                          }
                        >
                          <X size={15} />
                          <span>Cancel Booking</span>
                        </button>
                      )}

                      {canMarkVenuePaid && (
                        <button
                          type="button"
                          className="btn-secondary-link"
                          disabled={busyId === booking.id}
                          onClick={() => handleMarkVenuePaid(booking.id)}
                        >
                          <Wallet size={15} />
                          <span>Mark Venue Payment Received</span>
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
