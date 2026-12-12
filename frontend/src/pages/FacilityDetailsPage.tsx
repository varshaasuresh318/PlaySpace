import { useEffect, useState, type FormEvent } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  Clock,
  CreditCard,
  Edit3,
  Info,
  Layers,
  MapPin,
  Phone,
  ShieldCheck,
  Star,
  Users,
  Wallet,
  X,
} from "lucide-react";
import {
  createBooking,
  fetchFacilitySlots,
  fetchPaymentConfig,
} from "../api/bookings";
import { fetchFacilityById } from "../api/facilities";
import { SportVisual } from "../components/SportVisual";
import { useAuth } from "../context/AuthContext";
import { launchRazorpayCheckout } from "../utils/razorpayCheckout";
import {
  getFacilityColor,
  type Booking,
  type Facility,
  type PaymentMethod,
  type TimeSlot,
} from "../types/facility";

function getLocalTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

interface DetailsLocationState {
  successMessage?: string;
}

export function FacilityDetailsPage() {
  const { id } = useParams<{ id: string }>();
  const location = useLocation();
  const { user, token } = useAuth();

  const routeMessage =
    (location.state as DetailsLocationState | null)?.successMessage || "";
  const [dismissedBanner, setDismissedBanner] = useState(false);

  const [facility, setFacility] = useState<Facility | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notFound, setNotFound] = useState(false);
  const [retryCount, setRetryCount] = useState(0);

  // Booking workflow state
  const [bookingOpen, setBookingOpen] = useState(false);
  const [selectedDate, setSelectedDate] = useState<string>(getLocalTodayIso);
  const [slots, setSlots] = useState<TimeSlot[]>([]);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [slotsMessage, setSlotsMessage] = useState("");
  const [slotsError, setSlotsError] = useState("");
  const [selectedSlot, setSelectedSlot] = useState<TimeSlot | null>(null);
  const [slotRefreshKey, setSlotRefreshKey] = useState(0);

  // Player / team & payment inputs (null means inherit logged-in user default)
  const [playerNameInput, setPlayerNameInput] = useState<string | null>(null);
  const [playerEmailInput, setPlayerEmailInput] = useState<string | null>(null);
  const playerName = playerNameInput ?? (user?.full_name || "");
  const playerEmail = playerEmailInput ?? (user?.email || "");
  const [playerPhone, setPlayerPhone] = useState("");
  const [teamSize, setTeamSize] = useState("2");
  const [notes, setNotes] = useState("");
  const [paymentMethod, setPaymentMethod] =
    useState<PaymentMethod>("pay_at_venue");
  const [reviewConfirmed, setReviewConfirmed] = useState(false);

  const [bookingError, setBookingError] = useState("");
  const [submittingBooking, setSubmittingBooking] = useState(false);
  const [confirmedBooking, setConfirmedBooking] = useState<Booking | null>(
    null
  );
  const [paymentNotice, setPaymentNotice] = useState("");
  const [paymentOutcomeType, setPaymentOutcomeType] = useState<
    "success" | "warning" | "error"
  >("success");
  const [processingOnlinePayment, setProcessingOnlinePayment] = useState(false);

  // Payment gateway configuration state
  const [onlinePaymentEnabled, setOnlinePaymentEnabled] = useState(false);
  const [gatewayMessage, setGatewayMessage] = useState(
    "Checking payment gateway configuration..."
  );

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
          setGatewayMessage(
            "Unable to verify Razorpay gateway status. Online checkout is disabled."
          );
        }
      });

    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!id) {
      return;
    }

    const controller = new AbortController();

    async function loadFacility() {
      try {
        setLoading(true);
        setError("");
        setNotFound(false);

        const data = await fetchFacilityById(id!, controller.signal);
        setFacility(data);
      } catch (err) {
        if (err instanceof Error && err.name !== "AbortError") {
          if (err.message === "NOT_FOUND") {
            setNotFound(true);
          } else {
            setError(
              "Unable to load facility details. Please check your backend server."
            );
          }
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }

    loadFacility();

    return () => controller.abort();
  }, [id, retryCount]);

  // Fetch available slots whenever selectedDate or facility changes
  useEffect(() => {
    if (!id || !facility || !selectedDate) {
      return;
    }

    const controller = new AbortController();

    async function loadSlots() {
      try {
        setSlotsLoading(true);
        setSlotsError("");
        setSlotsMessage("");
        setSelectedSlot(null);

        const res = await fetchFacilitySlots(
          id!,
          selectedDate,
          controller.signal
        );
        setSlots(res.slots);
        setSlotsMessage(res.message || "");
      } catch (err) {
        if (err instanceof Error && err.name !== "AbortError") {
          setSlotsError(
            err.message || "Unable to fetch available slots for this date."
          );
          setSlots([]);
        }
      } finally {
        if (!controller.signal.aborted) {
          setSlotsLoading(false);
        }
      }
    }

    loadSlots();

    return () => controller.abort();
  }, [id, facility, selectedDate, slotRefreshKey]);

  function handleOpenBookingFlow() {
    setBookingOpen(true);
    setConfirmedBooking(null);
    setBookingError("");
    document.getElementById("booking-panel")?.scrollIntoView({
      behavior: "smooth",
      block: "start",
    });
  }

  async function handleSubmitBooking(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBookingError("");
    setPaymentNotice("");

    if (!facility) {
      return;
    }

    if (!token || !user) {
      setBookingError("Please log in to submit a booking request.");
      return;
    }

    if (!selectedDate) {
      setBookingError("Please select a booking date.");
      return;
    }

    if (!selectedSlot) {
      setBookingError("Please select an available time slot.");
      return;
    }

    if (playerName.trim().length < 2) {
      setBookingError("Please enter the player or team lead name.");
      return;
    }

    if (playerPhone.trim().length < 5) {
      setBookingError("Please enter a valid contact phone number.");
      return;
    }

    if (!playerEmail.trim().includes("@")) {
      setBookingError("Please enter a valid contact email.");
      return;
    }

    const parsedTeamSize = Number(teamSize);
    if (!Number.isFinite(parsedTeamSize) || parsedTeamSize < 1) {
      setBookingError("Team size must be at least 1 player.");
      return;
    }

    if (!reviewConfirmed) {
      setBookingError(
        "Please review your booking summary and check the confirmation box before submitting."
      );
      return;
    }

    try {
      setSubmittingBooking(true);
      const res = await createBooking(
        {
          facility_id: facility.id,
          booking_date: selectedDate,
          start_time: selectedSlot.start_time,
          end_time: selectedSlot.end_time,
          player_name: playerName.trim(),
          player_phone: playerPhone.trim(),
          player_email: playerEmail.trim(),
          team_size: Math.round(parsedTeamSize),
          notes: notes.trim(),
          payment_method: paymentMethod,
        },
        token
      );

      setConfirmedBooking(res.booking);
      setSlotRefreshKey((k) => k + 1);
      setReviewConfirmed(false);

      if (paymentMethod === "online") {
        await runRazorpayForBooking(res.booking, token);
      }
    } catch (err) {
      setBookingError(
        err instanceof Error
          ? err.message
          : "Unable to submit booking request. Please try again."
      );
      setSlotRefreshKey((k) => k + 1);
    } finally {
      setSubmittingBooking(false);
    }
  }

  async function runRazorpayForBooking(targetBooking: Booking, authToken: string) {
    try {
      setProcessingOnlinePayment(true);
      setPaymentNotice("");
      const result = await launchRazorpayCheckout(targetBooking, authToken);
      if (result.booking) {
        setConfirmedBooking(result.booking);
      }
      setPaymentNotice(result.message);
      setPaymentOutcomeType(
        result.outcome === "completed"
          ? "success"
          : result.outcome === "failed"
          ? "error"
          : "warning"
      );
    } catch (err) {
      setPaymentNotice(
        err instanceof Error
          ? err.message
          : "Unable to start Razorpay Checkout."
      );
      setPaymentOutcomeType("error");
    } finally {
      setProcessingOnlinePayment(false);
    }
  }

  if (loading) {
    return (
      <div className="page-container">
        <p className="loading-message">Loading facility details...</p>
      </div>
    );
  }

  if (notFound) {
    return (
      <div className="page-container">
        <div className="no-results details-state-box">
          <h2>Facility not found</h2>
          <p>
            The facility you requested does not exist or may have been removed.
          </p>
          <Link to="/facilities" className="btn-primary-link">
            <ArrowLeft size={16} />
            <span>Back to Explore Facilities</span>
          </Link>
        </div>
      </div>
    );
  }

  if (error || !facility) {
    return (
      <div className="page-container">
        <div className="no-results details-state-box">
          <h2>Something went wrong</h2>
          <p>{error || "Could not load facility information."}</p>
          <div className="details-error-actions">
            <button
              type="button"
              onClick={() => setRetryCount((count) => count + 1)}
            >
              Try again
            </button>
            <Link to="/facilities" className="btn-secondary-link">
              Back to Facilities
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const colorClass = getFacilityColor(facility.type);
  const amenitiesList = facility.amenities || [];
  const rulesList = facility.rules || [];
  const availableDays = facility.available_days || [];
  const slotDuration = facility.slot_duration_minutes || 60;
  const isOwnerOfThisFacility =
    Boolean(user && user.role === "owner" && facility.owner_user_id === user.id);

  return (
    <div className="page-container details-page">
      {routeMessage && !dismissedBanner && (
        <div className="status-banner success explore-banner" role="status">
          <CheckCircle2 size={18} />
          <span>{routeMessage}</span>
          <button
            type="button"
            className="banner-close-btn"
            aria-label="Dismiss notification"
            onClick={() => setDismissedBanner(true)}
          >
            <X size={16} />
          </button>
        </div>
      )}

      <div className="details-breadcrumb-bar">
        <Link to="/facilities" className="back-link">
          <ArrowLeft size={16} />
          <span>Back to Explore Facilities</span>
        </Link>

        {isOwnerOfThisFacility && (
          <Link
            to={`/facilities/${facility.id}/edit`}
            className="btn-secondary-link"
          >
            <Edit3 size={15} />
            <span>Edit Facility</span>
          </Link>
        )}
      </div>

      {/* Hero Overview Card */}
      <section className="details-header-card">
        <div className={`details-visual ${colorClass}`}>
          <span className="facility-tag">{facility.type}</span>
          <div className={`sport-badge-icon large ${colorClass}`}>
            <SportVisual sport={facility.sport} size={44} />
          </div>
          <span className="sport-label">{facility.sport}</span>
        </div>

        <div className="details-header-info">
          <div className="details-badges-row">
            <span className="details-type-pill">{facility.type} Facility</span>
            <span className="details-sport-pill">{facility.sport}</span>
            <span className="details-rating-pill">
              <Star size={14} fill="currentColor" />
              {facility.rating} Rating
            </span>
          </div>

          <div className="details-title-row">
            <div>
              <h1>{facility.name}</h1>
              <p className="details-lead">{facility.description}</p>
            </div>
            <button
              type="button"
              className="btn-primary-link book-now-hero-btn"
              onClick={handleOpenBookingFlow}
            >
              <span>Book Now</span>
              <ArrowRight size={16} />
            </button>
          </div>

          <div className="details-meta-grid">
            <div className="details-meta-item">
              <MapPin size={17} />
              <div>
                <small>Location</small>
                <strong>{facility.address || facility.location}</strong>
              </div>
            </div>

            <div className="details-meta-item">
              <Clock size={17} />
              <div>
                <small>Operating Hours ({slotDuration} min slots)</small>
                <strong>{facility.timings}</strong>
              </div>
            </div>

            <div className="details-meta-item">
              <Layers size={17} />
              <div>
                <small>Playing Surface</small>
                <strong>{facility.surface}</strong>
              </div>
            </div>

            <div className="details-meta-item">
              <Users size={17} />
              <div>
                <small>Capacity</small>
                <strong>{facility.capacity}</strong>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Main Details Layout */}
      <div className="details-body-grid">
        <div className="details-left-column">
          {/* Availability & Access */}
          <section className="details-card">
            <h2>Availability & Access Information</h2>
            <p className="details-card-subtitle">
              Saved operating schedule and slot rules for {facility.name}.
            </p>
            <div className="access-info-grid">
              <div>
                <small>Available Days</small>
                <div className="days-pill-row">
                  {availableDays.map((d) => (
                    <span key={d} className="day-badge">
                      {d}
                    </span>
                  ))}
                </div>
              </div>
              <div>
                <small>Slot Duration</small>
                <strong>{slotDuration} minutes per slot</strong>
              </div>
              <div>
                <small>Hourly Price</small>
                <strong>₹{facility.price} / hour</strong>
              </div>
              {facility.booking_restrictions && (
                <div className="full-span">
                  <small>Booking Restrictions</small>
                  <strong>{facility.booking_restrictions}</strong>
                </div>
              )}
            </div>
          </section>

          {/* Amenities — strictly database values */}
          <section className="details-card">
            <h2>Facilities & Amenities</h2>
            <p className="details-card-subtitle">
              Amenities provided by the facility owner.
            </p>
            {amenitiesList.length > 0 ? (
              <ul className="amenities-list">
                {amenitiesList.map((amenity) => (
                  <li key={amenity}>
                    <CheckCircle2 size={17} />
                    <span>{amenity}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="empty-relation-note">
                No amenities listed for this facility.
              </p>
            )}
          </section>

          {/* Facility Rules — strictly database values */}
          <section className="details-card">
            <h2>Access & Facility Rules</h2>
            <p className="details-card-subtitle">
              Rules specified by the facility owner.
            </p>
            {rulesList.length > 0 ? (
              <ul className="rules-list">
                {rulesList.map((rule) => (
                  <li key={rule}>
                    <ShieldCheck size={17} />
                    <span>{rule}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="empty-relation-note">
                No facility rules listed for this venue.
              </p>
            )}
          </section>

          {/* Contact Info */}
          <section className="details-card">
            <h2>Venue Desk Contact</h2>
            <div className="venue-contact-row">
              <div className="contact-chip">
                <Phone size={16} />
                <span>{facility.contact_phone}</span>
              </div>
              <div className="contact-chip">
                <MapPin size={16} />
                <span>{facility.location}</span>
              </div>
            </div>
          </section>
        </div>

        {/* Right Sidebar: Complete Booking Workflow */}
        <aside className="details-sidebar" id="booking-panel">
          <div className="estimator-card">
            <div className="estimator-price-row">
              <div>
                <span className="estimator-label">Facility Rate</span>
                <div className="estimator-price">
                  <strong>₹{facility.price}</strong>
                  <span>/ hour</span>
                </div>
              </div>
              <span className="estimator-type-tag">{facility.type}</span>
            </div>

            {confirmedBooking ? (
              <div className="booking-confirmation-box">
                <div className="confirmation-header">
                  <CheckCircle2 size={22} />
                  <div>
                    <h3>Booking Request Submitted</h3>
                    <p>
                      Reference ID: <strong>{confirmedBooking.booking_ref}</strong>
                    </p>
                  </div>
                </div>

                {paymentNotice && (
                  <div
                    className={`status-banner ${
                      paymentOutcomeType === "error"
                        ? "error"
                        : paymentOutcomeType === "warning"
                        ? "warning"
                        : "success"
                    }`}
                  >
                    {paymentOutcomeType === "error" ? (
                      <AlertCircle size={17} />
                    ) : paymentOutcomeType === "warning" ? (
                      <Info size={17} />
                    ) : (
                      <CheckCircle2 size={17} />
                    )}
                    <span>{paymentNotice}</span>
                  </div>
                )}

                <div className="confirmation-summary-list">
                  <div className="summary-row">
                    <span>Facility</span>
                    <strong>{confirmedBooking.facility_name}</strong>
                  </div>
                  <div className="summary-row">
                    <span>Date</span>
                    <span>{confirmedBooking.booking_date}</span>
                  </div>
                  <div className="summary-row">
                    <span>Time</span>
                    <span>{confirmedBooking.time_label}</span>
                  </div>
                  <div className="summary-row">
                    <span>Amount</span>
                    <strong>₹{confirmedBooking.total_amount}</strong>
                  </div>
                  <div className="summary-row">
                    <span>Booking Status</span>
                    <span className={`status-pill ${confirmedBooking.booking_status}`}>
                      {confirmedBooking.booking_status === "pending"
                        ? "Pending Approval"
                        : confirmedBooking.booking_status}
                    </span>
                  </div>
                  <div className="summary-row">
                    <span>Payment</span>
                    <span className={`status-pill payment-${confirmedBooking.payment_status}`}>
                      {confirmedBooking.payment_method === "pay_at_venue"
                        ? "Pay at Venue · "
                        : "Razorpay · "}
                      {confirmedBooking.payment_status}
                    </span>
                  </div>
                  {confirmedBooking.gateway_payment_id && (
                    <div className="summary-row">
                      <span>Transaction ID</span>
                      <code>{confirmedBooking.gateway_payment_id}</code>
                    </div>
                  )}
                  {confirmedBooking.failure_reason && (
                    <div className="summary-row">
                      <span>Payment Note</span>
                      <span className="failure-reason-text">
                        {confirmedBooking.failure_reason}
                      </span>
                    </div>
                  )}
                </div>

                <div className="confirmation-actions">
                  {confirmedBooking.payment_method === "online" &&
                    confirmedBooking.payment_status !== "completed" &&
                    confirmedBooking.booking_status !== "rejected" &&
                    confirmedBooking.booking_status !== "cancelled" &&
                    onlinePaymentEnabled &&
                    token && (
                      <button
                        type="button"
                        className="auth-submit-btn full-width"
                        disabled={processingOnlinePayment}
                        onClick={() =>
                          runRazorpayForBooking(confirmedBooking, token)
                        }
                      >
                        <CreditCard size={16} />
                        <span>
                          {processingOnlinePayment
                            ? "Opening Razorpay..."
                            : confirmedBooking.payment_status === "failed"
                            ? "Retry Razorpay Payment"
                            : "Pay Now via Razorpay"}
                        </span>
                      </button>
                    )}

                  {user && (
                    <Link to="/dashboard" className="btn-primary-link full-width">
                      View User Dashboard & Bookings
                    </Link>
                  )}
                  <button
                    type="button"
                    className="btn-secondary-link full-width"
                    onClick={() => {
                      setConfirmedBooking(null);
                      setPaymentNotice("");
                    }}
                  >
                    Book Another Slot
                  </button>
                </div>
              </div>
            ) : !bookingOpen ? (
              <div className="book-cta-intro">
                <p>
                  Select a date and available {slotDuration}-minute time slot to
                  submit a booking request directly to the facility owner.
                </p>
                <button
                  type="button"
                  className="auth-submit-btn full-width"
                  onClick={handleOpenBookingFlow}
                >
                  <span>Book Now</span>
                  <ArrowRight size={16} />
                </button>
              </div>
            ) : !user ? (
              <div className="auth-required-box">
                <h3>Sign in to Book</h3>
                <p>
                  Log in or create a PlaySpace account to select a slot and track
                  your booking confirmation.
                </p>
                <div className="confirmation-actions">
                  <Link to="/login" className="btn-primary-link full-width">
                    Log In
                  </Link>
                  <Link to="/signup" className="btn-secondary-link full-width">
                    Sign Up
                  </Link>
                </div>
              </div>
            ) : (
              <form className="booking-form" onSubmit={handleSubmitBooking} noValidate>
                {/* Step 1: Date */}
                <div className="form-field">
                  <label htmlFor="booking-date">
                    <CalendarDays size={14} /> 1. Select Date
                  </label>
                  <input
                    id="booking-date"
                    type="date"
                    min={getLocalTodayIso()}
                    value={selectedDate}
                    onChange={(e) => setSelectedDate(e.target.value)}
                    required
                  />
                </div>

                {/* Step 2: Time Slots */}
                <div className="form-field">
                  <label>
                    <Clock size={14} /> 2. Available Time Slots ({slotDuration} mins)
                  </label>

                  {slotsLoading ? (
                    <p className="slots-state-note">Checking slot availability...</p>
                  ) : slotsError ? (
                    <p className="form-error-text">{slotsError}</p>
                  ) : slots.length === 0 ? (
                    <p className="slots-state-note">
                      {slotsMessage || "No slots available for this date."}
                    </p>
                  ) : (
                    <div className="slots-grid">
                      {slots.map((slot) => {
                        const isSelected =
                          selectedSlot?.start_time === slot.start_time;
                        return (
                          <button
                            type="button"
                            key={slot.start_time}
                            disabled={!slot.available}
                            className={`slot-btn ${isSelected ? "selected" : ""} ${
                              !slot.available ? "unavailable" : ""
                            }`}
                            onClick={() => setSelectedSlot(slot)}
                          >
                            <span>{slot.label}</span>
                            <small>
                              {slot.available
                                ? `₹${slot.price}`
                                : slot.reason || "Unavailable"}
                            </small>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Step 3: Player / Team Details */}
                <div className="booking-subgrid">
                  <div className="form-field">
                    <label htmlFor="booking-player-name">
                      3. Player / Team Name *
                    </label>
                    <input
                      id="booking-player-name"
                      type="text"
                      value={playerName}
                      onChange={(e) => setPlayerNameInput(e.target.value)}
                      required
                    />
                  </div>

                  <div className="form-field">
                    <label htmlFor="booking-player-phone">Contact Phone *</label>
                    <input
                      id="booking-player-phone"
                      type="text"
                      placeholder="+91 98765 43210"
                      value={playerPhone}
                      onChange={(e) => setPlayerPhone(e.target.value)}
                      required
                    />
                  </div>

                  <div className="form-field">
                    <label htmlFor="booking-player-email">Contact Email *</label>
                    <input
                      id="booking-player-email"
                      type="email"
                      value={playerEmail}
                      onChange={(e) => setPlayerEmailInput(e.target.value)}
                      required
                    />
                  </div>

                  <div className="form-field">
                    <label htmlFor="booking-team-size">Players / Team Size *</label>
                    <input
                      id="booking-team-size"
                      type="text"
                      inputMode="numeric"
                      value={teamSize}
                      onChange={(e) => {
                        if (e.target.value === "" || /^\d+$/.test(e.target.value)) {
                          setTeamSize(e.target.value);
                        }
                      }}
                      required
                    />
                  </div>
                </div>

                <div className="form-field">
                  <label htmlFor="booking-notes">Notes for Owner (optional)</label>
                  <input
                    id="booking-notes"
                    type="text"
                    placeholder="e.g., Practice match, bringing own equipment"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                  />
                </div>

                {/* Step 4: Payment Method */}
                <div className="form-field">
                  <label>4. Select Payment Method</label>
                  <div className="role-toggle-grid">
                    <button
                      type="button"
                      className={`role-option-btn ${
                        paymentMethod === "pay_at_venue" ? "active" : ""
                      }`}
                      onClick={() => setPaymentMethod("pay_at_venue")}
                    >
                      <strong>
                        <Wallet size={14} /> Pay at Venue
                      </strong>
                      <small>Pay in person at the venue</small>
                    </button>

                    <button
                      type="button"
                      disabled={!onlinePaymentEnabled || facility.price <= 0}
                      className={`role-option-btn ${
                        paymentMethod === "online" ? "active" : ""
                      } ${!onlinePaymentEnabled || facility.price <= 0 ? "disabled" : ""}`}
                      onClick={() => setPaymentMethod("online")}
                    >
                      <strong>
                        <CreditCard size={14} /> Online Payment
                      </strong>
                      <small>
                        {onlinePaymentEnabled
                          ? "UPI, Cards & Netbanking (Razorpay)"
                          : "Gateway configuration required"}
                      </small>
                    </button>
                  </div>

                  {!onlinePaymentEnabled && (
                    <div className="gateway-disabled-notice">
                      <Info size={15} />
                      <span>
                        {gatewayMessage ||
                          "Online checkout is disabled because Razorpay credentials are not configured on the backend. You can still book using Pay at Venue."}
                      </span>
                    </div>
                  )}
                </div>

                {/* Step 5: Cost & Review Summary */}
                <div className="estimator-summary">
                  <div className="summary-row">
                    <span>Selected Date</span>
                    <span>{selectedDate}</span>
                  </div>
                  <div className="summary-row">
                    <span>Selected Slot</span>
                    <span>{selectedSlot ? selectedSlot.label : "None selected"}</span>
                  </div>
                  <div className="summary-row">
                    <span>Hourly Rate</span>
                    <span>₹{facility.price} / hour</span>
                  </div>
                  <div className="summary-row total">
                    <span>Total Booking Cost</span>
                    <strong>
                      ₹{selectedSlot ? selectedSlot.price : facility.price}
                    </strong>
                  </div>
                </div>

                <label className="review-checkbox-row">
                  <input
                    type="checkbox"
                    checked={reviewConfirmed}
                    onChange={(e) => setReviewConfirmed(e.target.checked)}
                  />
                  <span>
                    I have reviewed the facility rules, date, time slot, and
                    booking cost.
                  </span>
                </label>

                {bookingError && <p className="form-error-text">{bookingError}</p>}

                <button
                  type="submit"
                  className="auth-submit-btn full-width"
                  disabled={submittingBooking}
                >
                  <span>
                    {submittingBooking
                      ? "Submitting Request..."
                      : "Submit Booking Request"}
                  </span>
                  <ArrowRight size={16} />
                </button>
              </form>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
