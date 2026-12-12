export const WEEK_DAYS = [
  "Mon",
  "Tue",
  "Wed",
  "Thu",
  "Fri",
  "Sat",
  "Sun",
] as const;

export type WeekDay = (typeof WEEK_DAYS)[number];

export interface FacilityOperatingHour {
  day_of_week: string;
  opening_time: string;
  closing_time: string;
  slot_duration_minutes: number;
}

export interface Facility {
  id: number;
  name: string;
  type: "Government" | "Community" | "Private" | string;
  sport: string;
  location: string;
  price: number;
  rating: number;
  description: string;
  address?: string;
  timings?: string;
  opening_time?: string;
  closing_time?: string;
  available_days?: string[];
  slot_duration_minutes?: number;
  booking_restrictions?: string;
  surface?: string;
  capacity?: string;
  contact_phone?: string;
  owner_user_id?: number | null;
  amenities?: string[];
  rules?: string[];
  operating_hours?: FacilityOperatingHour[];
}

export interface TimeSlot {
  start_time: string;
  end_time: string;
  label: string;
  duration_minutes: number;
  price: number;
  available: boolean;
  reason: string;
}

export interface SlotAvailabilityResponse {
  date: string;
  is_open: boolean;
  message: string;
  slots: TimeSlot[];
}

export type BookingStatus = "pending" | "confirmed" | "rejected" | "cancelled";
export type PaymentMethod = "pay_at_venue" | "online";
export type PaymentStatus = "pending" | "completed" | "failed" | "refunded";

export interface Booking {
  id: number;
  booking_ref: string;
  facility_id: number;
  facility_name: string;
  facility_sport: string;
  facility_type: string;
  facility_location: string;
  player_user_id: number;
  player_name: string;
  player_phone: string;
  player_email: string;
  team_size: number;
  notes: string;
  booking_date: string;
  start_time: string;
  end_time: string;
  time_label: string;
  duration_minutes: number;
  hourly_rate: number;
  total_amount: number;
  booking_status: BookingStatus;
  owner_notes: string;
  payment_method: PaymentMethod;
  payment_status: PaymentStatus;
  payment_mode: string;
  gateway_order_id?: string | null;
  gateway_payment_id?: string | null;
  failure_reason?: string;
  created_at: string;
  updated_at: string;
}

export interface PaymentConfigResponse {
  online_payment_enabled: boolean;
  provider: string;
  message: string;
}

export interface PaymentOrderResponse {
  key_id: string;
  order_id: string;
  amount: number;
  amount_inr: number;
  currency: string;
  booking_ref: string;
}

export interface OwnerAnalyticsResponse {
  summary: {
    total_facilities: number;
    total_bookings: number;
    confirmed_bookings: number;
    pending_bookings: number;
    rejected_bookings: number;
    cancelled_bookings: number;
    collected_revenue_inr: number;
    pending_revenue_inr: number;
    online_payments_count: number;
    venue_payments_count: number;
  };
  by_facility: Array<{
    facility_id: number;
    facility_name: string;
    sport: string;
    total_bookings: number;
    confirmed_bookings: number;
    collected_revenue_inr: number;
  }>;
  by_day_of_week: Array<{
    day: string;
    bookings: number;
  }>;
  by_hour: Array<{
    time: string;
    bookings: number;
  }>;
  ml_readiness: {
    owner_booking_rows: number;
    platform_booking_rows: number;
    dataset_endpoint: string;
    model_status: string;
    feature_columns: string[];
  };
}

export interface MlStatusCounts {
  confirmed: number;
  pending: number;
  rejected: number;
  cancelled: number;
}

export interface MlModelStatusResponse {
  status: string;
  evaluation_status?: string;
  algorithm: string;
  trained_at: string;
  message: string;
  current_live_bookings: number;
  current_live_confirmed: number;
  new_bookings_since_training: number;
  dataset_summary: {
    raw_records: {
      actual_live_total: number;
      actual_live_statuses: MlStatusCounts;
      synthetic_historical_total: number;
      synthetic_historical_statuses: MlStatusCounts;
      combined_raw_total: number;
    };
    aggregated_observations: {
      total_observations: number;
      actual_live_observations: number;
      synthetic_historical_observations: number;
    };
    features: string[];
    target: string;
    excluded_statuses_from_demand: string[];
  };
  split: {
    method: string;
    train_size: number;
    test_size: number;
    train_date_range?: string;
    test_date_range?: string;
  };
  metrics: {
    mae: number;
    rmse: number;
    r2: number;
  } | null;
}

export interface DemandThresholdsLegend {
  low: string;
  moderate: string;
  high: string;
}

export interface MlForecastResponse {
  algorithm: string;
  facility_scope: string;
  forecast_start_date: string;
  forecast_end_date: string;
  thresholds: DemandThresholdsLegend;
  seven_day_forecast: Array<{
    date: string;
    day: string;
    is_weekend: boolean;
    is_open: boolean;
    valid_slot_count: number;
    predicted_demand: number;
  }>;
  hourly_forecast: Array<{
    hour: number;
    time_label: string;
    predicted_demand: number;
    demand_level: "High" | "Moderate" | "Low";
    sample_slots_count: number;
  }>;
  peak_hours: Array<{
    hour: number;
    time_label: string;
    predicted_demand: number;
    demand_level: "High" | "Moderate" | "Low";
    sample_slots_count: number;
  }>;
  low_demand_hours: Array<{
    hour: number;
    time_label: string;
    predicted_demand: number;
    demand_level: "High" | "Moderate" | "Low";
    sample_slots_count: number;
  }>;
  sports_comparison: Array<{
    sport: string;
    facility_count: number;
    predicted_avg_weekly_per_facility: number;
    predicted_total_weekly_platform: number;
    predicted_avg_slot_demand: number;
  }>;
}

export interface MlCustomPredictionResponse {
  facility_id: number;
  facility_name: string;
  sport: string;
  booking_date: string;
  day_of_week: string;
  is_weekend: boolean;
  is_open: boolean;
  hour_of_day: number;
  start_time: string;
  predicted_slot_demand: number;
  predicted_daily_demand: number;
  valid_slot_count: number;
  demand_level: "High" | "Moderate" | "Low";
  thresholds: DemandThresholdsLegend;
  status_note: string;
  algorithm: string;
}

export const CATEGORIES = [
  "All Facilities",
  "Government",
  "Community",
  "Private",
] as const;

export type Category = (typeof CATEGORIES)[number];

export function getFacilityColor(type: string): string {
  const colors: Record<string, string> = {
    Government: "green",
    Community: "orange",
    Private: "blue",
  };

  return colors[type] || "purple";
}
