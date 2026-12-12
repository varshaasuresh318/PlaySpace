import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  CalendarDays,
  CheckCircle2,
  Clock,
  Lock,
  MapPin,
  Phone,
  Plus,
  ShieldCheck,
  Trophy,
  X,
} from "lucide-react";
import {
  createFacility,
  fetchFacilityById,
  updateFacility,
} from "../api/facilities";
import { useAuth } from "../context/AuthContext";
import { WEEK_DAYS } from "../types/facility";

type FacilityType = "Government" | "Community" | "Private";

const AMENITY_PRESETS = [
  "Changing rooms",
  "Drinking water",
  "Washrooms",
  "Parking",
  "Floodlights",
  "Seating",
  "Equipment rental",
  "First-aid support",
];

const RULE_PRESETS = [
  "Appropriate sportswear and non-marking footwear required",
  "No outside food or beverages on the playing surface",
  "Cancellations must be requested at least 6 hours before slot time",
  "Equipment must be handled carefully and returned after play",
  "Maximum player capacity must not be exceeded",
];

export function RegisterFacilityPage() {
  const { id } = useParams<{ id: string }>();
  const isEditMode = Boolean(id);
  const navigate = useNavigate();
  const { token, user, isInitializing } = useAuth();

  const [loadingExisting, setLoadingExisting] = useState(isEditMode);
  const [loadError, setLoadError] = useState("");

  const [name, setName] = useState("");
  const [type, setType] = useState<FacilityType>("Community");
  const [sport, setSport] = useState("");
  const [location, setLocation] = useState("");
  const [address, setAddress] = useState("");
  const [price, setPrice] = useState("");
  const [description, setDescription] = useState("");
  const [openingTime, setOpeningTime] = useState("06:00");
  const [closingTime, setClosingTime] = useState("21:00");
  const [availableDays, setAvailableDays] = useState<string[]>([...WEEK_DAYS]);
  const [slotDuration, setSlotDuration] = useState<number>(60);
  const [surface, setSurface] = useState("");
  const [capacity, setCapacity] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [bookingRestrictions, setBookingRestrictions] = useState("");

  // Compulsory amenities & rules (starts empty for new facilities — never auto-invented)
  const [amenities, setAmenities] = useState<string[]>([]);
  const [customAmenity, setCustomAmenity] = useState("");

  const [rules, setRules] = useState<string[]>([]);
  const [customRule, setCustomRule] = useState("");

  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!isEditMode || !id) {
      return;
    }

    const controller = new AbortController();

    async function loadFacilityForEdit() {
      try {
        setLoadingExisting(true);
        setLoadError("");
        const existing = await fetchFacilityById(id!, controller.signal);

        if (user && existing.owner_user_id !== user.id) {
          setLoadError(
            "You do not have permission to edit this facility."
          );
          return;
        }

        setName(existing.name);
        if (
          existing.type === "Government" ||
          existing.type === "Community" ||
          existing.type === "Private"
        ) {
          setType(existing.type);
        }
        setSport(existing.sport);
        setLocation(existing.location);
        setAddress(existing.address || "");
        setPrice(String(existing.price));
        setDescription(existing.description);
        setOpeningTime(existing.opening_time || "06:00");
        setClosingTime(existing.closing_time || "21:00");
        setAvailableDays(
          existing.available_days && existing.available_days.length > 0
            ? existing.available_days
            : [...WEEK_DAYS]
        );
        setSlotDuration(existing.slot_duration_minutes || 60);
        setSurface(existing.surface || "");
        setCapacity(existing.capacity || "");
        setContactPhone(existing.contact_phone || "");
        setBookingRestrictions(existing.booking_restrictions || "");
        setAmenities(existing.amenities || []);
        setRules(existing.rules || []);
      } catch (err) {
        if (err instanceof Error && err.name !== "AbortError") {
          setLoadError(err.message || "Unable to load facility for editing.");
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoadingExisting(false);
        }
      }
    }

    loadFacilityForEdit();

    return () => controller.abort();
  }, [id, isEditMode, user]);

  function handlePriceChange(raw: string) {
    // Allow only empty string or non-negative digits — never alter user input unexpectedly
    if (raw === "" || /^\d+$/.test(raw)) {
      setPrice(raw);
    }
  }

  function toggleDay(day: string) {
    setAvailableDays((prev) =>
      prev.includes(day)
        ? prev.filter((item) => item !== day)
        : WEEK_DAYS.filter((d) => d === day || prev.includes(d))
    );
  }

  function togglePresetAmenity(preset: string) {
    setAmenities((prev) =>
      prev.includes(preset)
        ? prev.filter((item) => item !== preset)
        : [...prev, preset]
    );
  }

  function handleAddCustomAmenity() {
    const cleaned = customAmenity.trim();
    if (!cleaned) {
      return;
    }
    if (!amenities.some((a) => a.toLowerCase() === cleaned.toLowerCase())) {
      setAmenities((prev) => [...prev, cleaned]);
    }
    setCustomAmenity("");
  }

  function removeAmenity(target: string) {
    setAmenities((prev) => prev.filter((item) => item !== target));
  }

  function togglePresetRule(preset: string) {
    setRules((prev) =>
      prev.includes(preset)
        ? prev.filter((item) => item !== preset)
        : [...prev, preset]
    );
  }

  function handleAddCustomRule() {
    const cleaned = customRule.trim();
    if (!cleaned) {
      return;
    }
    if (!rules.some((r) => r.toLowerCase() === cleaned.toLowerCase())) {
      setRules((prev) => [...prev, cleaned]);
    }
    setCustomRule("");
  }

  function removeRule(target: string) {
    setRules((prev) => prev.filter((item) => item !== target));
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFormError("");

    if (!token || !user || user.role !== "owner") {
      setFormError("Please log in with a Facility Owner account to continue.");
      return;
    }

    const trimmedName = name.trim();
    const trimmedSport = sport.trim();
    const trimmedLocation = location.trim();
    const trimmedAddress = address.trim();
    const trimmedDescription = description.trim();
    const trimmedSurface = surface.trim();
    const trimmedCapacity = capacity.trim();
    const trimmedPhone = contactPhone.trim();

    if (trimmedName.length < 2) {
      setFormError("Please enter a valid facility name (at least 2 characters).");
      return;
    }
    if (trimmedSport.length < 2) {
      setFormError("Please enter the primary sport offered at this facility.");
      return;
    }
    if (price.trim() === "") {
      setFormError("Please enter the price per hour.");
      return;
    }
    const numericPrice = Number(price);
    if (!Number.isFinite(numericPrice) || numericPrice < 0) {
      setFormError("Please enter a valid non-negative price per hour.");
      return;
    }
    if (trimmedLocation.length < 2) {
      setFormError("Please enter the neighborhood or area location.");
      return;
    }
    if (trimmedAddress.length < 5) {
      setFormError("Please enter the complete street address.");
      return;
    }
    if (trimmedDescription.length < 10) {
      setFormError("Please provide a description of at least 10 characters.");
      return;
    }
    if (!openingTime || !closingTime) {
      setFormError("Please select both opening and closing timings.");
      return;
    }
    if (openingTime >= closingTime) {
      setFormError("Closing time must be later than opening time.");
      return;
    }
    if (availableDays.length === 0) {
      setFormError("Please select at least one available operating day.");
      return;
    }
    if (trimmedSurface.length < 2) {
      setFormError("Please specify the playing surface type.");
      return;
    }
    if (trimmedCapacity.length < 2) {
      setFormError("Please specify the player capacity.");
      return;
    }
    if (trimmedPhone.length < 5) {
      setFormError("Please enter valid contact details.");
      return;
    }
    if (amenities.length === 0) {
      setFormError(
        "Please select or add at least one amenity available at your facility."
      );
      return;
    }
    if (rules.length === 0) {
      setFormError(
        "Please select or add at least one facility rule for players."
      );
      return;
    }

    const payload = {
      name: trimmedName,
      type,
      sport: trimmedSport,
      location: trimmedLocation,
      address: trimmedAddress,
      price: Math.round(numericPrice),
      description: trimmedDescription,
      opening_time: openingTime,
      closing_time: closingTime,
      available_days: availableDays,
      slot_duration_minutes: slotDuration,
      booking_restrictions: bookingRestrictions.trim(),
      surface: trimmedSurface,
      capacity: trimmedCapacity,
      contact_phone: trimmedPhone,
      amenities,
      rules,
    };

    try {
      setSubmitting(true);
      if (isEditMode && id) {
        const response = await updateFacility(id, payload, token);
        navigate(`/facilities/${response.facility.id}`, {
          state: {
            successMessage: `${response.facility.name} details have been updated.`,
          },
        });
      } else {
        const response = await createFacility(payload, token);
        navigate("/facilities", {
          state: {
            successMessage: `${response.facility.name} has been registered successfully and is now listed below.`,
          },
        });
      }
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : "Unable to save facility right now. Please try again."
      );
    } finally {
      setSubmitting(false);
    }
  }

  if (isInitializing || loadingExisting) {
    return (
      <div className="page-container">
        <p className="loading-message">Loading facility workspace...</p>
      </div>
    );
  }

  if (!user || user.role !== "owner") {
    return (
      <div className="page-container">
        <div className="no-results details-state-box">
          <Lock size={34} />
          <h2>Facility Owner Account Required</h2>
          <p>
            {user
              ? `You are currently signed in as a Player (${user.full_name}). Sign in or create a Facility Owner account to register and manage sports facilities.`
              : "Please sign in with a Facility Owner account to register a sports venue and manage booking requests."}
          </p>
          <div className="details-error-actions">
            <Link to="/login" className="btn-primary-link">
              Log In
            </Link>
            <Link to="/signup?role=owner" className="btn-primary-link">
              Sign Up as Facility Owner
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="page-container">
        <div className="no-results details-state-box">
          <h2>Cannot Edit Facility</h2>
          <p>{loadError}</p>
          <Link to="/owner/dashboard" className="btn-primary-link">
            <ArrowLeft size={16} />
            <span>Back to Owner Dashboard</span>
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="page-container">
      <div className="details-breadcrumb">
        <Link
          to={isEditMode ? "/owner/dashboard" : "/facilities"}
          className="back-link"
        >
          <ArrowLeft size={16} />
          <span>
            {isEditMode ? "Back to Owner Dashboard" : "Back to Explore Facilities"}
          </span>
        </Link>
      </div>

      <section className="page-hero">
        <span className="section-eyebrow">
          {isEditMode ? "EDIT FACILITY" : "FOR FACILITY OWNERS"}
        </span>
        <h1>
          {isEditMode ? (
            <>
              Update <span>{name || "facility details"}</span>
            </>
          ) : (
            <>
              Register a <span>sports facility</span>
            </>
          )}
        </h1>
        <p>
          Provide accurate facility pricing, operating schedule, amenities, and
          rules. All saved information is displayed directly to players when
          booking slots.
        </p>
        <p className="signed-in-hint">
          <CheckCircle2 size={15} />
          <span>
            Managing as <strong>{user.full_name}</strong> ({user.email})
          </span>
        </p>
      </section>

      <section className="register-form-card">
        <form className="register-form" onSubmit={handleSubmit} noValidate>
          {/* Section 1: Basic Facility Info */}
          <div className="form-section-block">
            <h2 className="form-section-title">1. Facility Details</h2>
            <div className="register-form-grid">
              <div className="form-field">
                <label htmlFor="facility-name">
                  <Building2 size={14} /> Facility Name *
                </label>
                <input
                  id="facility-name"
                  type="text"
                  placeholder="e.g., Koramangala Sports Complex"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                />
              </div>

              <div className="form-field">
                <label htmlFor="facility-type">Facility Type *</label>
                <select
                  id="facility-type"
                  value={type}
                  onChange={(e) => setType(e.target.value as FacilityType)}
                >
                  <option value="Government">Government</option>
                  <option value="Community">Community</option>
                  <option value="Private">Private</option>
                </select>
              </div>

              <div className="form-field">
                <label htmlFor="facility-sport">
                  <Trophy size={14} /> Sport *
                </label>
                <input
                  id="facility-sport"
                  type="text"
                  placeholder="e.g., Basketball, Badminton, Football"
                  value={sport}
                  onChange={(e) => setSport(e.target.value)}
                  required
                />
              </div>

              <div className="form-field">
                <label htmlFor="facility-price">Price Per Hour (₹) *</label>
                <input
                  id="facility-price"
                  type="text"
                  inputMode="numeric"
                  className="no-spinner-input"
                  placeholder="Type hourly price (e.g., 450)"
                  value={price}
                  onChange={(e) => handlePriceChange(e.target.value)}
                  onWheel={(e) => e.currentTarget.blur()}
                  required
                />
              </div>

              <div className="form-field">
                <label htmlFor="facility-location">
                  <MapPin size={14} /> Area / Location *
                </label>
                <input
                  id="facility-location"
                  type="text"
                  placeholder="e.g., Koramangala"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  required
                />
              </div>

              <div className="form-field">
                <label htmlFor="facility-contact">
                  <Phone size={14} /> Contact Details *
                </label>
                <input
                  id="facility-contact"
                  type="text"
                  placeholder="e.g., +91 98765 43210"
                  value={contactPhone}
                  onChange={(e) => setContactPhone(e.target.value)}
                  required
                />
              </div>

              <div className="form-field full-span">
                <label htmlFor="facility-address">Complete Address *</label>
                <input
                  id="facility-address"
                  type="text"
                  placeholder="Street, landmark, area, city, PIN code"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  required
                />
              </div>

              <div className="form-field">
                <label htmlFor="facility-surface">Surface Type *</label>
                <input
                  id="facility-surface"
                  type="text"
                  placeholder="e.g., Wooden Indoor Court, Artificial Turf"
                  value={surface}
                  onChange={(e) => setSurface(e.target.value)}
                  required
                />
              </div>

              <div className="form-field">
                <label htmlFor="facility-capacity">Capacity *</label>
                <input
                  id="facility-capacity"
                  type="text"
                  placeholder="e.g., Up to 12 players per slot"
                  value={capacity}
                  onChange={(e) => setCapacity(e.target.value)}
                  required
                />
              </div>

              <div className="form-field full-span">
                <label htmlFor="facility-description">Description *</label>
                <textarea
                  id="facility-description"
                  rows={3}
                  placeholder="Describe the facility, available courts/grounds, lighting, and suitability for matches or practice."
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  required
                />
              </div>
            </div>
          </div>

          {/* Section 2: Availability & Access Information */}
          <div className="form-section-block">
            <h2 className="form-section-title">
              2. Availability & Access Information *
            </h2>
            <div className="register-form-grid">
              <div className="form-field">
                <label htmlFor="facility-open">
                  <Clock size={14} /> Opening Time *
                </label>
                <input
                  id="facility-open"
                  type="time"
                  value={openingTime}
                  onChange={(e) => setOpeningTime(e.target.value)}
                  required
                />
              </div>

              <div className="form-field">
                <label htmlFor="facility-close">
                  <Clock size={14} /> Closing Time *
                </label>
                <input
                  id="facility-close"
                  type="time"
                  value={closingTime}
                  onChange={(e) => setClosingTime(e.target.value)}
                  required
                />
              </div>

              <div className="form-field">
                <label htmlFor="facility-slot-duration">Slot Duration *</label>
                <select
                  id="facility-slot-duration"
                  value={slotDuration}
                  onChange={(e) => setSlotDuration(Number(e.target.value))}
                >
                  <option value={60}>60 minutes (1 hour)</option>
                  <option value={90}>90 minutes (1.5 hours)</option>
                  <option value={120}>120 minutes (2 hours)</option>
                </select>
              </div>

              <div className="form-field">
                <label htmlFor="facility-restrictions">
                  Booking Restrictions (optional)
                </label>
                <input
                  id="facility-restrictions"
                  type="text"
                  placeholder="e.g., Max 2 consecutive slots per team"
                  value={bookingRestrictions}
                  onChange={(e) => setBookingRestrictions(e.target.value)}
                />
              </div>

              <div className="form-field full-span">
                <label>
                  <CalendarDays size={14} /> Available Days *
                </label>
                <div className="day-selector-row">
                  {WEEK_DAYS.map((day) => {
                    const selected = availableDays.includes(day);
                    return (
                      <button
                        type="button"
                        key={day}
                        className={`day-chip ${selected ? "selected" : ""}`}
                        onClick={() => toggleDay(day)}
                      >
                        {day}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          {/* Section 3: Compulsory Amenities */}
          <div className="form-section-block">
            <h2 className="form-section-title">
              3. Amenities * ({amenities.length} selected)
            </h2>
            <p className="form-section-help">
              Select all amenities available at this facility or add custom
              ones. At least one amenity is required.
            </p>

            <div className="preset-chips-grid">
              {AMENITY_PRESETS.map((preset) => {
                const selected = amenities.includes(preset);
                return (
                  <button
                    type="button"
                    key={preset}
                    className={`preset-chip ${selected ? "selected" : ""}`}
                    onClick={() => togglePresetAmenity(preset)}
                  >
                    <span>{preset}</span>
                  </button>
                );
              })}
            </div>

            <div className="custom-entry-row">
              <input
                type="text"
                placeholder="Add another amenity (e.g., Covered Pavilion)"
                value={customAmenity}
                onChange={(e) => setCustomAmenity(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleAddCustomAmenity();
                  }
                }}
              />
              <button
                type="button"
                className="add-item-btn"
                onClick={handleAddCustomAmenity}
              >
                <Plus size={15} />
                <span>Add Amenity</span>
              </button>
            </div>

            {amenities.length > 0 && (
              <div className="selected-items-list">
                {amenities.map((item) => (
                  <span key={item} className="selected-tag">
                    <CheckCircle2 size={13} />
                    <span>{item}</span>
                    <button
                      type="button"
                      aria-label={`Remove ${item}`}
                      onClick={() => removeAmenity(item)}
                    >
                      <X size={13} />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Section 4: Compulsory Facility Rules */}
          <div className="form-section-block">
            <h2 className="form-section-title">
              4. Facility Rules * ({rules.length} added)
            </h2>
            <p className="form-section-help">
              Add the actual rules players must follow at your facility. At
              least one rule is required.
            </p>

            <div className="preset-chips-grid">
              {RULE_PRESETS.map((preset) => {
                const selected = rules.includes(preset);
                return (
                  <button
                    type="button"
                    key={preset}
                    className={`preset-chip ${selected ? "selected" : ""}`}
                    onClick={() => togglePresetRule(preset)}
                  >
                    <span>{preset}</span>
                  </button>
                );
              })}
            </div>

            <div className="custom-entry-row">
              <input
                type="text"
                placeholder="Add a custom rule (e.g., Metal studs not allowed)"
                value={customRule}
                onChange={(e) => setCustomRule(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleAddCustomRule();
                  }
                }}
              />
              <button
                type="button"
                className="add-item-btn"
                onClick={handleAddCustomRule}
              >
                <Plus size={15} />
                <span>Add Rule</span>
              </button>
            </div>

            {rules.length > 0 && (
              <ul className="selected-rules-list">
                {rules.map((rule) => (
                  <li key={rule}>
                    <ShieldCheck size={15} />
                    <span>{rule}</span>
                    <button
                      type="button"
                      aria-label={`Remove rule ${rule}`}
                      onClick={() => removeRule(rule)}
                    >
                      <X size={14} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {formError && <p className="form-error-text">{formError}</p>}

          <div className="register-form-actions">
            <Link
              to={isEditMode ? "/owner/dashboard" : "/facilities"}
              className="btn-secondary-link"
            >
              Cancel
            </Link>
            <button
              type="submit"
              className="auth-submit-btn register-submit-btn"
              disabled={submitting}
            >
              <span>
                {submitting
                  ? isEditMode
                    ? "Saving Changes..."
                    : "Registering..."
                  : isEditMode
                  ? "Save Facility Changes"
                  : "Register Facility"}
              </span>
              <ArrowRight size={16} />
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
