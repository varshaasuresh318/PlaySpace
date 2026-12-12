import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertCircle,
  CalendarDays,
  CheckCircle2,
  Clock,
  CreditCard,
  Info,
  Lock,
  MapPin,
  RefreshCw,
  Wallet,
  X,
  XCircle,
} from "lucide-react";
import {
  cancelMyBooking,
  fetchMyBookings,
  fetchPaymentConfig,
} from "../api/bookings";
import { useAuth } from "../context/AuthContext";
import type { Booking } from "../types/facility";
import { launchRazorpayCheckout } from "../utils/razorpayCheckout";

type UserDashboardTab =
  | "all"
  | "confirmed"
  | "pending"
  | "payments"
  | "closed";

export function UserDashboardPage() {
  const { user, token, isInitializing } = useAuth();
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [activeTab, setActiveTab] = useState<UserDashboardTab>("all");
  const [loading, setLoading] = useState(Boolean(token));
  const [error, setError] = useState("");
  const [actionNotice, setActionNotice] = useState("");
  const [actionWarning, setActionWarning] = useState("");
  const [busyBookingId, setBusyBookingId] = useState<number | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  const [onlinePaymentEnabled, setOnlinePaymentEnabled] = useState(false);
  const [gatewayMessage, setGatewayMessage] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    fetchPaymentConfig(controller.signal)
      .then((cfg) => {
        setOnlinePaymentEnabled(cfg.online_payment_enabled);
        setGatewayMessage(cfg.message || "");
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setOnlinePaymentEnabled(false);
        }
      });

    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!token) {
      return;
    }

    const controller = new AbortController();

    async function loadBookings() {
      try {
        setLoading(true);
        setError("");
        const data = await fetchMyBookings(token!, controller.signal);
        setBookings(data.bookings);
      } catch (err) {
        if (err instanceof Error && err.name !== "AbortError") {
          setError(err.message || "Unable to load your dashboard.");
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }

    loadBookings();

    return () => controller.abort();
  }, [token, refreshKey]);

  async function handleCancelBooking(bookingId: number) {
    if (!token) {
      return;
    }
    try {
      setBusyBookingId(bookingId);
      setError("");
      setActionNotice("");
      setActionWarning("");
      const res = await cancelMyBooking(bookingId, token);
      setBookings((prev) =>
        prev.map((item) => (item.id === bookingId ? res.booking : item))
      );
      setActionNotice(`Booking ${res.booking.booking_ref} has been cancelled.`);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to cancel booking."
      );
    } finally {
      setBusyBookingId(null);
    }
  }

  async function handleStartOnlinePayment(booking: Booking) {
    if (!token) {
      return;
    }
    try {
      setBusyBookingId(booking.id);
      setError("");
      setActionNotice("");
      setActionWarning("");

      const result = await launchRazorpayCheckout(booking, token);
      if (result.booking) {
        setBookings((prev) =>
          prev.map((item) =>
            item.id === result.booking!.id ? result.booking! : item
          )
        );
      }

      if (result.outcome === "completed") {
        setActionNotice(result.message);
      } else if (result.outcome === "failed") {
        setError(result.message);
      } else {
        setActionWarning(result.message);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to open Razorpay Checkout."
      );
    } finally {
      setBusyBookingId(null);
    }
  }

  if (isInitializing) {
    return (
      <div className="page-container">
        <p className="loading-message">Loading your dashboard...</p>
      </div>
    );
  }

  if (!user || !token) {
    return (
      <div className="page-container">
        <div className="no-results details-state-box">
          <Lock size={34} />
          <h2>Sign In to Access User Dashboard</h2>
          <p>
            Log in with your PlaySpace account to manage bookings, view
            payments, and track booking history.
          </p>
          <div className="details-error-actions">
            <Link to="/login" className="btn-primary-link">
              Log In
            </Link>
            <Link to="/signup" className="btn-secondary-link">
              Sign Up
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const confirmedCount = bookings.filter(
    (b) => b.booking_status === "confirmed"
  ).length;
  const pendingCount = bookings.filter(
    (b) => b.booking_status === "pending"
  ).length;
  const paidTotal = bookings
    .filter(
      (b) =>
        b.payment_status === "completed" &&
        b.booking_status !== "rejected" &&
        b.booking_status !== "cancelled"
    )
    .reduce((sum, b) => sum + b.total_amount, 0);
  const pendingPaymentTotal = bookings
    .filter(
      (b) =>
        b.payment_status === "pending" &&
        (b.booking_status === "pending" || b.booking_status === "confirmed")
    )
    .reduce((sum, b) => sum + b.total_amount, 0);

  const visibleBookings = bookings.filter((b) => {
    if (activeTab === "confirmed") return b.booking_status === "confirmed";
    if (activeTab === "pending") return b.booking_status === "pending";
    if (activeTab === "closed") {
      return (
        b.booking_status === "cancelled" || b.booking_status === "rejected"
      );
    }
    return true;
  });

  return (
    <div className="page-container">
      <section className="page-hero">
        <div className="page-hero-top">
          <div>
            <span className="section-eyebrow">USER DASHBOARD</span>
            <h1>
              Welcome, <span>{user.full_name}</span>
            </h1>
            <p>
              Manage your upcoming facility bookings, review payment records,
              and track your complete booking history in one place.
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
            <Link to="/facilities" className="btn-primary-link">
              Explore & Book Slot
            </Link>
          </div>
        </div>
      </section>

      {actionNotice && (
        <div className="status-banner success explore-banner" role="status">
          <CheckCircle2 size={18} />
          <span>{actionNotice}</span>
          <button
            type="button"
            className="banner-close-btn"
            aria-label="Dismiss notification"
            onClick={() => setActionNotice("")}
          >
            <X size={16} />
          </button>
        </div>
      )}

      {actionWarning && (
        <div className="status-banner warning explore-banner" role="status">
          <Info size={18} />
          <span>{actionWarning}</span>
          <button
            type="button"
            className="banner-close-btn"
            aria-label="Dismiss notification"
            onClick={() => setActionWarning("")}
          >
            <X size={16} />
          </button>
        </div>
      )}

      {error && (
        <div className="status-banner error explore-banner" role="alert">
          <AlertCircle size={18} />
          <span>{error}</span>
          <button
            type="button"
            className="banner-close-btn"
            aria-label="Dismiss error"
            onClick={() => setError("")}
          >
            <X size={16} />
          </button>
        </div>
      )}

      {/* User KPI Summary */}
      <section className="owner-stats-grid">
        <div className="owner-stat-card">
          <small>Total Bookings</small>
          <strong>{bookings.length}</strong>
        </div>
        <div className="owner-stat-card">
          <small>Confirmed Slots</small>
          <strong>{confirmedCount}</strong>
        </div>
        <div className="owner-stat-card">
          <small>Pending Approval</small>
          <strong>{pendingCount}</strong>
        </div>
        <div className="owner-stat-card">
          <small>Total Paid / Pending</small>
          <strong>₹{paidTotal}</strong>
          <span className="stat-subtext">₹{pendingPaymentTotal} pending</span>
        </div>
      </section>

      {/* Dashboard Navigation Tabs */}
      <div className="dashboard-tabs-bar">
        <button
          type="button"
          className={`filter-chip ${activeTab === "all" ? "selected" : ""}`}
          onClick={() => setActiveTab("all")}
        >
          All Bookings ({bookings.length})
        </button>
        <button
          type="button"
          className={`filter-chip ${activeTab === "confirmed" ? "selected" : ""}`}
          onClick={() => setActiveTab("confirmed")}
        >
          Confirmed ({confirmedCount})
        </button>
        <button
          type="button"
          className={`filter-chip ${activeTab === "pending" ? "selected" : ""}`}
          onClick={() => setActiveTab("pending")}
        >
          Pending ({pendingCount})
        </button>
        <button
          type="button"
          className={`filter-chip ${activeTab === "payments" ? "selected" : ""}`}
          onClick={() => setActiveTab("payments")}
        >
          Payments & Receipts
        </button>
        <button
          type="button"
          className={`filter-chip ${activeTab === "closed" ? "selected" : ""}`}
          onClick={() => setActiveTab("closed")}
        >
          Cancelled / Rejected
        </button>
      </div>

      {loading ? (
        <p className="loading-message">Loading your bookings and payments...</p>
      ) : activeTab === "payments" ? (
        bookings.length === 0 ? (
          <div className="no-results details-state-box">
            <Wallet size={32} />
            <h2>No payment records yet</h2>
            <p>
              Once you submit a facility booking, your Pay-at-Venue and Razorpay
              payment records appear here.
            </p>
            <Link to="/facilities" className="btn-primary-link">
              Explore Facilities
            </Link>
          </div>
        ) : (
          <div className="bookings-list-grid">
            {bookings.map((booking) => {
              const canPayOnline =
                booking.payment_method === "online" &&
                booking.payment_status !== "completed" &&
                booking.booking_status !== "rejected" &&
                booking.booking_status !== "cancelled";

              return (
                <article key={booking.id} className="booking-history-card">
                  <div className="booking-card-top">
                    <div>
                      <span className="booking-ref-tag">
                        Booking Ref: {booking.booking_ref}
                      </span>
                      <h2>{booking.facility_name}</h2>
                      <p className="booking-meta-sub">
                        <CalendarDays size={14} />
                        <span>
                          {booking.booking_date} · {booking.time_label}
                        </span>
                      </p>
                    </div>
                    <div className="booking-badges-stack">
                      <span
                        className={`status-pill payment-${booking.payment_status}`}
                      >
                        Payment: {booking.payment_status}
                      </span>
                      <span className={`status-pill ${booking.booking_status}`}>
                        Booking: {booking.booking_status}
                      </span>
                    </div>
                  </div>

                  <div className="booking-details-row">
                    <div>
                      <small>Method</small>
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
                    <div>
                      <small>Order ID</small>
                      <strong>
                        {booking.gateway_order_id ? (
                          <code>{booking.gateway_order_id}</code>
                        ) : (
                          "—"
                        )}
                      </strong>
                    </div>
                    <div>
                      <small>Payment ID</small>
                      <strong>
                        {booking.gateway_payment_id ? (
                          <code>{booking.gateway_payment_id}</code>
                        ) : (
                          "—"
                        )}
                      </strong>
                    </div>
                  </div>

                  {booking.failure_reason && (
                    <p className="form-error-text">
                      Payment failed: {booking.failure_reason}
                    </p>
                  )}

                  {canPayOnline && !onlinePaymentEnabled && gatewayMessage && (
                    <div className="gateway-disabled-notice">
                      <Info size={15} />
                      <span>{gatewayMessage}</span>
                    </div>
                  )}

                  {canPayOnline && (
                    <div className="booking-card-actions">
                      <button
                        type="button"
                        className="btn-primary-link"
                        disabled={
                          busyBookingId === booking.id || !onlinePaymentEnabled
                        }
                        onClick={() => handleStartOnlinePayment(booking)}
                      >
                        <CreditCard size={15} />
                        <span>
                          {busyBookingId === booking.id
                            ? "Opening Razorpay..."
                            : booking.payment_status === "failed"
                            ? "Retry Razorpay Payment"
                            : "Pay Now via Razorpay"}
                        </span>
                      </button>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )
      ) : visibleBookings.length === 0 ? (
        <div className="no-results details-state-box">
          <CalendarDays size={32} />
          <h2>
            {bookings.length === 0
              ? "No bookings yet"
              : "No bookings in this category"}
          </h2>
          <p>
            {bookings.length === 0
              ? "Explore sports facilities and book your first time slot to see it listed here."
              : "Switch tabs above or book a new facility slot."}
          </p>
          <Link to="/facilities" className="btn-primary-link">
            Explore Facilities
          </Link>
        </div>
      ) : (
        <div className="bookings-list-grid">
          {visibleBookings.map((booking) => {
            const canCancel =
              booking.booking_status === "pending" ||
              booking.booking_status === "confirmed";
            const canPayOnline =
              booking.payment_method === "online" &&
              booking.payment_status !== "completed" &&
              booking.booking_status !== "rejected" &&
              booking.booking_status !== "cancelled";

            return (
              <article key={booking.id} className="booking-history-card">
                <div className="booking-card-top">
                  <div>
                    <span className="booking-ref-tag">
                      Ref: {booking.booking_ref}
                    </span>
                    <h2>
                      <Link to={`/facilities/${booking.facility_id}`}>
                        {booking.facility_name}
                      </Link>
                    </h2>
                    <p className="booking-meta-sub">
                      <MapPin size={14} />
                      <span>
                        {booking.facility_location} · {booking.facility_sport} (
                        {booking.facility_type})
                      </span>
                    </p>
                  </div>

                  <div className="booking-badges-stack">
                    <span className={`status-pill ${booking.booking_status}`}>
                      Booking: {booking.booking_status}
                    </span>
                    <span
                      className={`status-pill payment-${booking.payment_status}`}
                    >
                      Payment: {booking.payment_status}
                    </span>
                  </div>
                </div>

                <div className="booking-details-row">
                  <div>
                    <small>Date</small>
                    <strong>
                      <CalendarDays size={14} /> {booking.booking_date}
                    </strong>
                  </div>
                  <div>
                    <small>Time Slot</small>
                    <strong>
                      <Clock size={14} /> {booking.time_label}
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
                    <small>Total Amount</small>
                    <strong>₹{booking.total_amount}</strong>
                  </div>
                </div>

                {(booking.gateway_payment_id || booking.gateway_order_id) && (
                  <div className="transaction-meta-bar">
                    {booking.gateway_order_id && (
                      <span>
                        Order ID: <code>{booking.gateway_order_id}</code>
                      </span>
                    )}
                    {booking.gateway_payment_id && (
                      <span>
                        Payment ID: <code>{booking.gateway_payment_id}</code>
                      </span>
                    )}
                  </div>
                )}

                {booking.failure_reason && (
                  <p className="form-error-text">
                    Payment failed: {booking.failure_reason}
                  </p>
                )}

                {booking.owner_notes && (
                  <p className="owner-note-banner">
                    <strong>Owner Note:</strong> {booking.owner_notes}
                  </p>
                )}

                {canPayOnline && !onlinePaymentEnabled && gatewayMessage && (
                  <div className="gateway-disabled-notice">
                    <Info size={15} />
                    <span>{gatewayMessage}</span>
                  </div>
                )}

                <div className="booking-card-actions">
                  <Link
                    to={`/facilities/${booking.facility_id}`}
                    className="btn-secondary-link"
                  >
                    View Facility
                  </Link>

                  {canPayOnline && (
                    <button
                      type="button"
                      className="btn-primary-link"
                      disabled={
                        busyBookingId === booking.id || !onlinePaymentEnabled
                      }
                      onClick={() => handleStartOnlinePayment(booking)}
                    >
                      <CreditCard size={15} />
                      <span>
                        {busyBookingId === booking.id
                          ? "Opening Razorpay..."
                          : booking.payment_status === "failed"
                          ? "Retry Razorpay Payment"
                          : "Pay Now via Razorpay"}
                      </span>
                    </button>
                  )}

                  {canCancel && (
                    <button
                      type="button"
                      className="btn-danger-outline"
                      disabled={busyBookingId === booking.id}
                      onClick={() => handleCancelBooking(booking.id)}
                    >
                      <XCircle size={15} />
                      <span>Cancel Booking</span>
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
