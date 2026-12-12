import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useLocation } from "react-router-dom";
import {
  CheckCircle2,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { fetchFacilities } from "../api/facilities";
import { FacilityCard } from "../components/FacilityCard";
import { CATEGORIES, type Facility } from "../types/facility";

type SortOption = "recommended" | "price-asc" | "price-desc" | "rating-desc";

interface ExploreLocationState {
  successMessage?: string;
}

export function ExploreFacilitiesPage() {
  const location = useLocation();
  const successMessage =
    (location.state as ExploreLocationState | null)?.successMessage || "";
  const [dismissedBanner, setDismissedBanner] = useState(false);

  const [search, setSearch] = useState("");
  const [submittedSearch, setSubmittedSearch] = useState("");
  const [activeCategory, setActiveCategory] = useState<string>("All Facilities");
  const [sortBy, setSortBy] = useState<SortOption>("recommended");
  const [retryCount, setRetryCount] = useState(0);

  const [facilities, setFacilities] = useState<Facility[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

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
        setTotalCount(data.count);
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

  const sortedFacilities = useMemo(() => {
    const list = [...facilities];
    if (sortBy === "price-asc") {
      return list.sort((a, b) => a.price - b.price);
    }
    if (sortBy === "price-desc") {
      return list.sort((a, b) => b.price - a.price);
    }
    if (sortBy === "rating-desc") {
      return list.sort((a, b) => b.rating - a.rating);
    }
    return list;
  }, [facilities, sortBy]);

  function handleSearchSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSubmittedSearch(search.trim());
  }

  function handleClearSearch() {
    setSearch("");
    setSubmittedSearch("");
  }

  function handleExploreAllReset() {
    setSearch("");
    setSubmittedSearch("");
    setActiveCategory("All Facilities");
    setSortBy("recommended");
  }

  const hasActiveFilters =
    submittedSearch !== "" ||
    activeCategory !== "All Facilities" ||
    sortBy !== "recommended";

  return (
    <div className="page-container">
      {successMessage && !dismissedBanner && (
        <div className="status-banner success explore-banner" role="status">
          <CheckCircle2 size={18} />
          <span>{successMessage}</span>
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

      <section className="page-hero">
        <div className="page-hero-top">
          <div>
            <span className="section-eyebrow">EXPLORE FACILITIES</span>
            <h1>
              All sports venues <span>in one place</span>
            </h1>
            <p>
              Browse verified government, community, and private facilities.
              Search by facility name, sport, or neighborhood.
            </p>
          </div>
          <Link to="/register-facility" className="btn-primary-link">
            <Plus size={16} />
            <span>Register Facility</span>
          </Link>
        </div>

        <div className="explore-toolbar">
          <form className="search-box explore-search" onSubmit={handleSearchSubmit}>
            <Search size={20} className="search-icon" />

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

          <button
            type="button"
            className="explore-reset-btn"
            onClick={handleExploreAllReset}
          >
            <RotateCcw size={15} />
            <span>Explore All</span>
          </button>
        </div>
      </section>

      <section className="explore-content">
        <div className="explore-controls-bar">
          <div className="category-filters explore-filters">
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
          </div>

          <div className="sort-control">
            <SlidersHorizontal size={15} />
            <label htmlFor="facility-sort">Sort:</label>
            <select
              id="facility-sort"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortOption)}
            >
              <option value="recommended">Default order</option>
              <option value="price-asc">Price: Low to High</option>
              <option value="price-desc">Price: High to Low</option>
              <option value="rating-desc">Highest Rated</option>
            </select>
          </div>
        </div>

        {!loading && !error && (
          <div className="results-summary-bar">
            <p className="search-status-note">
              Showing <strong>{totalCount}</strong>{" "}
              {totalCount === 1 ? "facility" : "facilities"}
              {activeCategory !== "All Facilities"
                ? ` in ${activeCategory}`
                : ""}
              {submittedSearch ? ` matching “${submittedSearch}”` : ""}
            </p>

            {hasActiveFilters && (
              <button
                type="button"
                className="reset-inline-btn"
                onClick={handleExploreAllReset}
              >
                Reset all filters
              </button>
            )}
          </div>
        )}

        {loading && (
          <p className="loading-message">Loading sports facilities...</p>
        )}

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

        {!loading && !error && (
          <>
            <div className="facility-grid">
              {sortedFacilities.map((facility) => (
                <FacilityCard key={facility.id} facility={facility} />
              ))}
            </div>

            {sortedFacilities.length === 0 && (
              <div className="no-results">
                <Search size={30} />
                <h3>No facilities found</h3>
                <p>
                  No sports spaces matched your current search or category
                  filter.
                </p>
                <button type="button" onClick={handleExploreAllReset}>
                  Explore all facilities
                </button>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
