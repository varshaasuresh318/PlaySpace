import { Trophy, Target, Compass, Award, Dumbbell } from "lucide-react";

interface SportVisualProps {
  sport: string;
  size?: number;
}

/**
 * Renders a crisp vector icon representing each sport instead of emojis.
 */
export function SportVisual({ sport, size = 34 }: SportVisualProps) {
  const normalized = sport.toLowerCase();

  if (normalized.includes("football")) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="9.5" />
        <polygon points="12 7 15.8 9.8 14.3 14.3 9.7 14.3 8.2 9.8" />
        <path d="M12 2.5V7" />
        <path d="M21 9.5L15.8 9.8" />
        <path d="M17.5 19.5L14.3 14.3" />
        <path d="M6.5 19.5L9.7 14.3" />
        <path d="M3 9.5L8.2 9.8" />
      </svg>
    );
  }

  if (normalized.includes("badminton")) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <ellipse cx="14.5" cy="9.5" rx="5.5" ry="6.5" transform="rotate(45 14.5 9.5)" />
        <path d="M9.8 14.2L4.5 19.5" />
        <path d="M3.5 18.5L5.5 20.5" />
        <path d="M12 7L17 12" />
        <path d="M10.5 10.5L13.5 13.5" />
      </svg>
    );
  }

  if (normalized.includes("tennis")) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="9.5" />
        <path d="M6.2 4.6C8.8 7.5 8.8 16.5 6.2 19.4" />
        <path d="M17.8 4.6C15.2 7.5 15.2 16.5 17.8 19.4" />
      </svg>
    );
  }

  if (normalized.includes("cricket")) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M15.5 3.5L20.5 8.5L10 19L5 14L15.5 3.5Z" />
        <path d="M7.5 16.5L3.5 20.5" />
        <circle cx="18.5" cy="17.5" r="2.5" />
      </svg>
    );
  }

  if (normalized.includes("basketball")) {
    return <Target size={size} />;
  }

  if (normalized.includes("swim")) {
    return <Compass size={size} />;
  }

  if (normalized.includes("gym") || normalized.includes("fitness")) {
    return <Dumbbell size={size} />;
  }

  if (normalized.includes("athletics")) {
    return <Award size={size} />;
  }

  return <Trophy size={size} />;
}
