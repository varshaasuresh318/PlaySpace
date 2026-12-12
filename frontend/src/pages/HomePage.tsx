import { useEffect, useState, type FormEvent } from "react";
import { Link, useLocation } from "react-router-dom";
import {
  Search,
  ArrowRight,
  Trophy,
  ShieldCheck,
  Users,
  Building2,
  CalendarDays,
  CheckCircle2,
  X,
} from "lucide-react";
import { fetchFacilities } from "../api/facilities";
import { FacilityCard } from "../components/FacilityCard";
import { useAuth } from "../context/AuthContext";
import { CATEGORIES, type Facility } from "../types/facility";

interface HomeLocationState {
  authNotice?: string;
}

export function HomePage() {
  const { user } = useAuth();
  const location = useLocation();
  const routeNotice =
    (location.state as HomeLocationState | null)?.authNotice || "";
  const [dismissedNotice, setDismissedNotice] = useState(false);

  const [search, setSearch] = useState("");
  const [submittedSearch, setSubmittedSearch] = useState("");
  const [activeCategory, setActiveCategory] = useState<string>("All Facilities");
  const [retryCount, setRetryCount] = useState(0);

  const [facilities, setFacilities] = useState<Facility[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Fetch facility data from the Python backend only when submittedSearch,
  // activeCategory, or retryCount changes (not on every keystroke).
  useEffect(() => {
    const controller = new AbortController();

    async function loadFacilities() {
      try {
        setLoading(true);
        setError("");

        const data = await fetchFacilities(
          submittedSearch,
          activeCategory,
          controller.signal
        );
        setFacilities(data.facilities);
      } catch (err) {
        if (err instanceof Error && err.name !== "AbortError") {
          setError(
            "Unable to load facilities. Please check your backend server."
          );
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }

    loadFacilities();

    return () => controller.abort();
  }, [submittedSearch, activeCategory, retryCount]);

  function handleSearchSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSubmittedSearch(search.trim());
    document.getElementById("facilities")?.scrollIntoView({
      behavior: "smooth",
    });
  }

  function handleClearSearch() {
    setSearch("");
    setSubmittedSearch("");
  }

  function handleResetFilters() {
    setSearch("");
    setSubmittedSearch("");
    setActiveCategory("All Facilities");
  }

  const hasActiveFilters =
    submittedSearch !== "" || activeCategory !== "All Facilities";

  return (
    <>
      {routeNotice && !dismissedNotice && (
        <div className="page-banner-wrap">
          <div className="status-banner success" role="status">
            <CheckCircle2 size={18} />
            <span>{routeNotice}</span>
            {user && (
              <Link
                to={user.role === "owner" ? "/owner/dashboard" : "/dashboard"}
                className="banner-action-link"
              >
                {user.role === "owner" ? "Owner Dashboard" : "User Dashboard"}
                <ArrowRight size={14} />
              </Link>
            )}
            <button
              type="button"
              className="banner-close-btn"
              aria-label="Dismiss notification"
              onClick={() => setDismissedNotice(true)}
            >
              <X size={16} />
            </button>
          </div>
        </div>
      )}

      {/* Hero Section */}
      <section className="hero" id="home">
        <div className="hero-content">
          <div className="hero-badge">
            <Trophy size={15} />
            <span>YOUR GAME. YOUR SPACE.</span>
          </div>

          <h1>
            Find your game.
            <br />
            <span>Book your space.</span>
          </h1>

          <p className="hero-description">
            Discover sports facilities around you, check availability, and
            reserve your perfect playing space.
          </p>

          <form className="search-box" onSubmit={handleSearchSubmit}>
            <Search size={21} className="search-icon" />

            <input
              type="text"
              placeholder="Search sport, facility or location..."
              aria-label="Search sport, facility or location"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />

            {search && (
              <button
                type="button"
                className="clear-search-btn"
                aria-label="Clear search"
                onClick={handleClearSearch}
              >
                <X size={16} />
              </button>
            )}

            <button type="submit" className="search-submit-btn">
              Search
            </button>
          </form>

          <div className="hero-trust">
            <div className="trust-item">
              <ShieldCheck size={17} />
              <span>Verified facilities</span>
            </div>

            <div className="trust-item">
              <CalendarDays size={17} />
              <span>Easy booking</span>
            </div>

            <div className="trust-item">
              <Users size={17} />
              <span>For every player</span>
            </div>
          </div>
        </div>

        {/* Hero Illustration */}
        <div className="hero-visual">
          <div className="hero-orb orb-one"></div>
          <div className="hero-orb orb-two"></div>

          <div className="hero-court">
            <div className="court-center"></div>
            <div className="court-circle"></div>
            <div className="court-line line-top"></div>
            <div className="court-line line-bottom"></div>
            <div className="court-box box-left"></div>
            <div className="court-box box-right"></div>
            <span className="court-ball">⚽</span>
          </div>

          <div className="floating-card floating-top">
            <span className="floating-icon">🏆</span>

            <div>
              <strong>Find your facility</strong>
              <small>Explore nearby places to play</small>
            </div>
          </div>

          <div className="floating-card floating-bottom">
            <div className="avatar-stack">
              <span>👤</span>
              <span>👤</span>
              <span>👤</span>
            </div>

            <div>
              <strong>Bring your team</strong>
              <small>Make every game count</small>
            </div>
          </div>
        </div>
      </section>

      {/* Information Strip */}
      <section className="stats-strip" id="about">
        <div className="stat">
          <Trophy size={22} />

          <div>
            <strong>Multiple Sports</strong>
            <small>Find your favourite game</small>
          </div>
        </div>

        <div className="stat">
          <Building2 size={22} />

          <div>
            <strong>Multiple Facility Types</strong>
            <small>Public, community & private</small>
          </div>
        </div>

        <div className="stat">
          <ShieldCheck size={22} />

          <div>
            <strong>Simple & Transparent</strong>
            <small>Facility-specific booking rules</small>
          </div>
        </div>
      </section>

      {/* Facilities Section */}
      <section className="facilities-section" id="facilities">
        <div className="section-heading">
          <div>
            <span className="section-eyebrow">EXPLORE PLACES TO PLAY</span>

            <h2>
              Find a facility <span>for your game</span>
            </h2>

            <p>
              Explore sports spaces that fit your game, team and budget.
            </p>
          </div>

          <Link
            to="/facilities"
            state={{ resetFilters: true }}
            onClick={handleResetFilters}
            className="view-all"
          >
            Explore all <ArrowRight size={16} />
          </Link>
        </div>

        {/* Category Filters */}
        <div className="category-filters">
          {CATEGORIES.map((category) => (
            <button
              type="button"
              key={category}
              className={`filter-chip ${
                activeCategory === category ? "selected" : ""
              }`}
              onClick={() => setActiveCategory(category)}
            >
              {category}
            </button>
          ))}

          {hasActiveFilters && (
            <button
              type="button"
              className="reset-inline-btn"
              onClick={handleResetFilters}
            >
              Reset filters
            </button>
          )}
        </div>

        {submittedSearch && !loading && !error && (
          <p className="search-status-note">
            Showing results for <strong>“{submittedSearch}”</strong>
            {activeCategory !== "All Facilities"
              ? ` in ${activeCategory} facilities`
              : ""}
            {" · "}
            {facilities.length}{" "}
            {facilities.length === 1 ? "facility" : "facilities"} found
          </p>
        )}

        {/* Loading Message */}
        {loading && (
          <p className="loading-message">Loading sports facilities...</p>
        )}

        {/* Error Message */}
        {error && (
          <div className="no-results">
            <h3>Something went wrong</h3>
            <p>{error}</p>

            <button
              type="button"
              onClick={() => setRetryCount((count) => count + 1)}
            >
              Try again
            </button>
          </div>
        )}

        {/* Facility Cards */}
        {!loading && !error && (
          <>
            <div className="facility-grid">
              {facilities.map((facility) => (
                <FacilityCard key={facility.id} facility={facility} />
              ))}
            </div>

            {/* No Results */}
            {facilities.length === 0 && (
              <div className="no-results">
                <Search size={30} />

                <h3>No facilities found</h3>

                <p>Try another sport, location or category.</p>

                <button type="button" onClick={handleResetFilters}>
                  Clear filters
                </button>
              </div>
            )}
          </>
        )}
      </section>

      {/* Facility Owner Section */}
      <section className="cta-section">
        <div>
          <span>ARE YOU A FACILITY OWNER?</span>

          <h2>Bring your sports space to more people.</h2>

          <p>Manage your facility and bookings in one place.</p>
        </div>

        <Link to="/register-facility" className="cta-button">
          Register a Facility <ArrowRight size={17} />
        </Link>
      </section>
    </>
  );
}
