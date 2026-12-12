import { Link } from "react-router-dom";
import { MapPin, ArrowRight, Star } from "lucide-react";
import { getFacilityColor, type Facility } from "../types/facility";
import { SportVisual } from "./SportVisual";

interface FacilityCardProps {
  facility: Facility;
}

export function FacilityCard({ facility }: FacilityCardProps) {
  const colorClass = getFacilityColor(facility.type);

  return (
    <article className="facility-card">
      <div className={`facility-image ${colorClass}`}>
        <span className="facility-tag">{facility.type}</span>

        <div className={`sport-badge-icon ${colorClass}`} aria-hidden="true">
          <SportVisual sport={facility.sport} size={32} />
        </div>

        <span className="sport-label">{facility.sport}</span>
      </div>

      <div className="facility-info">
        <div className="facility-type">{facility.type} Facility</div>

        <h3>{facility.name}</h3>

        <div className="facility-location">
          <MapPin size={15} />
          <span>{facility.location}</span>

          <span className="rating">
            <Star size={14} fill="currentColor" />
            {facility.rating}
          </span>
        </div>

        <p className="facility-description">{facility.description}</p>

        <div className="facility-footer">
          <div className="price">
            <strong>₹{facility.price}</strong>
            <span>/ hour</span>
          </div>

          <Link to={`/facilities/${facility.id}`} className="book-btn">
            View Facility <ArrowRight size={16} />
          </Link>
        </div>
      </div>
    </article>
  );
}
