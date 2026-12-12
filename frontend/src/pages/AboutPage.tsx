import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  Building2,
  CalendarCheck,
  Compass,
  Landmark,
  ShieldCheck,
  Users,
} from "lucide-react";
import { fetchFacilities } from "../api/facilities";
import { useAuth } from "../context/AuthContext";
import type { Facility } from "../types/facility";

export function AboutPage() {
  const { user } = useAuth();
  const [facilities, setFacilities] = useState<Facility[]>([]);
  const [backendConnected, setBackendConnected] = useState<boolean | null>(null);

  useEffect(() => {
    const controller = new AbortController();

    async function loadSummary() {
      try {
        const data = await fetchFacilities("", "All Facilities", controller.signal);
        setFacilities(data.facilities);
        setBackendConnected(true);
      } catch (err) {
        if (err instanceof Error && err.name !== "AbortError") {
          setBackendConnected(false);
        }
      }
    }

    loadSummary();

    return () => controller.abort();
  }, []);

  const counts = {
    total: facilities.length,
    Government: facilities.filter((f) => f.type === "Government").length,
    Community: facilities.filter((f) => f.type === "Community").length,
    Private: facilities.filter((f) => f.type === "Private").length,
  };

  return (
    <div className="page-container">
      {/* Header Section */}
      <section className="page-hero about-hero">
        <span className="section-eyebrow">ABOUT PLAYSPACE</span>
        <h1>
          Unified Community Sports Facility <span>Access & Management</span>
        </h1>
        <p className="about-lead">
          PlaySpace brings Government grounds, Community neighborhood courts,
          and Private sports clubs together into one transparent, easy-to-browse
          platform so players can find spaces that fit their sport and budget.
        </p>

        <div className="about-cta-row">
          <Link to="/facilities" className="btn-primary-link">
            <span>Explore Facilities</span>
            <ArrowRight size={16} />
          </Link>
          {user ? (
            <Link to="/register-facility" className="btn-secondary-link">
              Register a Facility
            </Link>
          ) : (
            <Link to="/signup" className="btn-secondary-link">
              Create an Account
            </Link>
          )}
        </div>
      </section>

      {/* Live Backend Summary Strip */}
      <section className="about-metrics-section">
        <div className="about-metrics-card">
          <div className="metric-item">
            <strong>{backendConnected ? counts.total : "4"}</strong>
            <span>Listed Venues</span>
          </div>
          <div className="metric-item">
            <strong>{backendConnected ? counts.Government : "2"}</strong>
            <span>Government Grounds</span>
          </div>
          <div className="metric-item">
            <strong>{backendConnected ? counts.Community : "1"}</strong>
            <span>Community Courts</span>
          </div>
          <div className="metric-item">
            <strong>{backendConnected ? counts.Private : "1"}</strong>
            <span>Private Clubs</span>
          </div>
        </div>
        <p className="backend-status-caption">
          {backendConnected === true
            ? "Live counts synced with the FastAPI backend (/api/facilities)."
            : backendConnected === false
            ? "Showing sample directory summary (FastAPI backend offline)."
            : "Checking live facility counts from backend..."}
        </p>
      </section>

      {/* Facility Types Explained */}
      <section className="about-section">
        <div className="about-section-header">
          <span className="section-eyebrow">THREE ACCESS TIERS</span>
          <h2>Every kind of community playing space</h2>
          <p>
            Players often struggle because public, local, and private venues
            are scattered across different systems. PlaySpace unifies them.
          </p>
        </div>

        <div className="about-cards-grid">
          <article className="info-panel-card">
            <div className="info-panel-icon green">
              <Landmark size={22} />
            </div>
            <h3>Government Facilities</h3>
            <p>
              Municipal stadiums, public grounds, and civic arenas offering
              affordable access and large outdoor fields for community sports.
            </p>
          </article>

          <article className="info-panel-card">
            <div className="info-panel-icon orange">
              <Users size={22} />
            </div>
            <h3>Community Courts</h3>
            <p>
              Neighborhood indoor and outdoor courts managed by local groups,
              ideal for everyday recreational games and student matches.
            </p>
          </article>

          <article className="info-panel-card">
            <div className="info-panel-icon blue">
              <Building2 size={22} />
            </div>
            <h3>Private Clubs</h3>
            <p>
              Professionally maintained pay-and-play clubs featuring floodlit
              courts, locker rooms, and structured coaching hours.
            </p>
          </article>
        </div>
      </section>

      {/* How It Works */}
      <section className="about-section">
        <div className="about-section-header">
          <span className="section-eyebrow">HOW IT WORKS</span>
          <h2>Built for clarity and ease of use</h2>
        </div>

        <div className="about-cards-grid">
          <article className="info-panel-card">
            <div className="info-panel-icon green">
              <Compass size={22} />
            </div>
            <h3>1. Search & Filter</h3>
            <p>
              Search by sport, venue name, or neighborhood and filter across
              Government, Community, and Private categories.
            </p>
          </article>

          <article className="info-panel-card">
            <div className="info-panel-icon green">
              <ShieldCheck size={22} />
            </div>
            <h3>2. Review Rules & Pricing</h3>
            <p>
              View transparent hourly rates, operating timings, amenities, and
              facility-specific footwear or ID guidelines before visiting.
            </p>
          </article>

          <article className="info-panel-card">
            <div className="info-panel-icon green">
              <CalendarCheck size={22} />
            </div>
            <h3>3. Plan Your Session</h3>
            <p>
              Estimate slot duration and costs on each facility details page and
              reach the venue desk directly with confidence.
            </p>
          </article>
        </div>
      </section>
    </div>
  );
}
