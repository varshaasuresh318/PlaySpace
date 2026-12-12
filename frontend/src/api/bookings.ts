import { API_BASE_URL, parseApiError } from "./facilities";
import type {
  Booking,
  MlCustomPredictionResponse,
  MlForecastResponse,
  MlModelStatusResponse,
  OwnerAnalyticsResponse,
  PaymentConfigResponse,
  PaymentMethod,
  PaymentOrderResponse,
  SlotAvailabilityResponse,
} from "../types/facility";

export interface CreateBookingPayload {
  facility_id: number;
  booking_date: string;
  start_time: string;
  end_time: string;
  player_name: string;
  player_phone: string;
  player_email: string;
  team_size: number;
  notes: string;
  payment_method: PaymentMethod;
}

export async function fetchFacilitySlots(
  facilityId: number | string,
  date: string,
  signal?: AbortSignal
): Promise<SlotAvailabilityResponse> {
  const params = new URLSearchParams({ date });
  const response = await fetch(
    `${API_BASE_URL}/api/facilities/${facilityId}/slots?${params.toString()}`,
    { signal }
  );

  if (!response.ok) {
    throw new Error(
      await parseApiError(response, "Unable to load available time slots.")
    );
  }

  return response.json() as Promise<SlotAvailabilityResponse>;
}

export async function createBooking(
  payload: CreateBookingPayload,
  token: string
): Promise<{ message: string; booking: Booking }> {
  const response = await fetch(`${API_BASE_URL}/api/bookings`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    throw new Error(
      await parseApiError(response, "Unable to submit booking request.")
    );
  }

  return response.json() as Promise<{ message: string; booking: Booking }>;
}

export async function fetchMyBookings(
  token: string,
  signal?: AbortSignal
): Promise<{ count: number; bookings: Booking[] }> {
  const response = await fetch(`${API_BASE_URL}/api/bookings/my`, {
    headers: { Authorization: `Bearer ${token}` },
    signal,
  });

  if (!response.ok) {
    throw new Error(
      await parseApiError(response, "Unable to load your booking history.")
    );
  }

  return response.json() as Promise<{ count: number; bookings: Booking[] }>;
}

export async function cancelMyBooking(
  bookingId: number,
  token: string
): Promise<{ message: string; booking: Booking }> {
  const response = await fetch(`${API_BASE_URL}/api/bookings/${bookingId}/cancel`, {
    method: "PATCH",
    headers: { Authorization: `Bearer ${token}` },
  });

  if (!response.ok) {
    throw new Error(
      await parseApiError(response, "Unable to cancel booking.")
    );
  }

  return response.json() as Promise<{ message: string; booking: Booking }>;
}

export async function fetchOwnerBookings(
  statusFilter: string,
  token: string,
  signal?: AbortSignal
): Promise<{ count: number; bookings: Booking[] }> {
  const params = new URLSearchParams({ status: statusFilter });
  const response = await fetch(
    `${API_BASE_URL}/api/owner/bookings?${params.toString()}`,
    {
      headers: { Authorization: `Bearer ${token}` },
      signal,
    }
  );

  if (!response.ok) {
    throw new Error(
      await parseApiError(response, "Unable to load facility booking requests.")
    );
  }

  return response.json() as Promise<{ count: number; bookings: Booking[] }>;
}

export async function updateOwnerBookingStatus(
  bookingId: number,
  status: "confirmed" | "rejected" | "cancelled",
  ownerNotes: string,
  token: string
): Promise<{ message: string; booking: Booking }> {
  const response = await fetch(
    `${API_BASE_URL}/api/owner/bookings/${bookingId}/status`,
    {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ status, owner_notes: ownerNotes }),
    }
  );

  if (!response.ok) {
    throw new Error(
      await parseApiError(response, "Unable to update booking status.")
    );
  }

  return response.json() as Promise<{ message: string; booking: Booking }>;
}

export async function markVenuePaymentReceived(
  bookingId: number,
  token: string
): Promise<{ message: string; booking: Booking }> {
  const response = await fetch(
    `${API_BASE_URL}/api/owner/bookings/${bookingId}/payment`,
    {
      method: "PATCH",
      headers: { Authorization: `Bearer ${token}` },
    }
  );

  if (!response.ok) {
    throw new Error(
      await parseApiError(response, "Unable to update payment status.")
    );
  }

  return response.json() as Promise<{ message: string; booking: Booking }>;
}

export async function fetchPaymentConfig(
  signal?: AbortSignal
): Promise<PaymentConfigResponse> {
  const response = await fetch(`${API_BASE_URL}/api/payments/config`, {
    signal,
  });

  if (!response.ok) {
    throw new Error(
      await parseApiError(response, "Unable to check payment gateway status.")
    );
  }

  return response.json() as Promise<PaymentConfigResponse>;
}

export async function createPaymentOrder(
  bookingId: number,
  token: string
): Promise<PaymentOrderResponse> {
  const response = await fetch(`${API_BASE_URL}/api/payments/create-order`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ booking_id: bookingId }),
  });

  if (!response.ok) {
    throw new Error(
      await parseApiError(response, "Unable to create Razorpay payment order.")
    );
  }

  return response.json() as Promise<PaymentOrderResponse>;
}

export async function verifyPayment(
  payload: {
    booking_id: number;
    razorpay_order_id: string;
    razorpay_payment_id: string;
    razorpay_signature: string;
  },
  token: string
): Promise<{ message: string; booking: Booking }> {
  const response = await fetch(`${API_BASE_URL}/api/payments/verify`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    throw new Error(
      await parseApiError(response, "Razorpay payment verification failed.")
    );
  }

  return response.json() as Promise<{
    message: string;
    booking: Booking;
  }>;
}

export async function recordPaymentFailure(
  payload: {
    booking_id: number;
    razorpay_order_id: string;
    razorpay_payment_id?: string;
    error_code?: string;
    error_description?: string;
  },
  token: string
): Promise<{ message: string; booking: Booking }> {
  const response = await fetch(`${API_BASE_URL}/api/payments/record-failure`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    throw new Error(
      await parseApiError(response, "Unable to record payment failure.")
    );
  }

  return response.json() as Promise<{
    message: string;
    booking: Booking;
  }>;
}

export async function fetchOwnerAnalytics(
  token: string,
  signal?: AbortSignal
): Promise<OwnerAnalyticsResponse> {
  const response = await fetch(`${API_BASE_URL}/api/owner/analytics`, {
    headers: { Authorization: `Bearer ${token}` },
    signal,
  });

  if (!response.ok) {
    throw new Error(
      await parseApiError(response, "Unable to load owner analytics.")
    );
  }

  return response.json() as Promise<OwnerAnalyticsResponse>;
}

export async function fetchMlModelStatus(
  token: string,
  signal?: AbortSignal
): Promise<MlModelStatusResponse> {
  const response = await fetch(`${API_BASE_URL}/api/owner/ml/status`, {
    headers: { Authorization: `Bearer ${token}` },
    signal,
  });

  if (!response.ok) {
    throw new Error(
      await parseApiError(response, "Unable to load ML model status.")
    );
  }

  return response.json() as Promise<MlModelStatusResponse>;
}

export async function fetchMlForecast(
  token: string,
  facilityId?: number | null,
  signal?: AbortSignal
): Promise<MlForecastResponse> {
  const params = new URLSearchParams({ days: "7" });
  if (facilityId) {
    params.set("facility_id", String(facilityId));
  }

  const response = await fetch(
    `${API_BASE_URL}/api/owner/ml/forecast?${params.toString()}`,
    {
      headers: { Authorization: `Bearer ${token}` },
      signal,
    }
  );

  if (!response.ok) {
    throw new Error(
      await parseApiError(response, "Unable to load ML demand forecast.")
    );
  }

  return response.json() as Promise<MlForecastResponse>;
}

export async function predictCustomDemand(
  payload: {
    facility_id: number;
    booking_date: string;
    start_time: string;
  },
  token: string
): Promise<MlCustomPredictionResponse> {
  const response = await fetch(`${API_BASE_URL}/api/owner/ml/predict`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    throw new Error(
      await parseApiError(response, "Unable to predict booking demand.")
    );
  }

  return response.json() as Promise<MlCustomPredictionResponse>;
}

export async function retrainMlModel(
  token: string
): Promise<MlModelStatusResponse> {
  const response = await fetch(`${API_BASE_URL}/api/owner/ml/retrain`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
  });

  if (!response.ok) {
    throw new Error(
      await parseApiError(response, "Unable to retrain demand model.")
    );
  }

  return response.json() as Promise<MlModelStatusResponse>;
}
