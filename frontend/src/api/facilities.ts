import type { Facility } from "../types/facility";

const DEFAULT_DEPLOYED_API_URL = "https://playspace-api.onrender.com";

const rawApiBaseUrl = (
  import.meta.env.VITE_API_URL ||
  (import.meta.env.DEV ? "" : DEFAULT_DEPLOYED_API_URL)
).trim();

export const API_BASE_URL = rawApiBaseUrl.replace(/\/+$/, "");

export interface FetchFacilitiesResponse {
  count: number;
  facilities: Facility[];
}

export interface FacilityPayload {
  name: string;
  type: "Government" | "Community" | "Private";
  sport: string;
  location: string;
  address: string;
  price: number;
  description: string;
  opening_time: string;
  closing_time: string;
  available_days: string[];
  slot_duration_minutes: number;
  booking_restrictions: string;
  surface: string;
  capacity: string;
  contact_phone: string;
  amenities: string[];
  rules: string[];
}

export async function parseApiError(
  response: Response,
  fallback: string
): Promise<string> {
  try {
    const data = (await response.json()) as {
      detail?: string | Array<{ msg?: string; loc?: Array<string | number> }>;
    };
    if (typeof data.detail === "string" && data.detail.trim()) {
      return data.detail;
    }
    if (Array.isArray(data.detail) && data.detail[0]?.msg) {
      return data.detail[0].msg;
    }
  } catch {
    // Ignore non-JSON bodies
  }
  return fallback;
}

export async function fetchFacilities(
  search: string,
  category: string,
  signal?: AbortSignal
): Promise<FetchFacilitiesResponse> {
  const params = new URLSearchParams({
    search: search.trim(),
    category,
  });

  const response = await fetch(
    `${API_BASE_URL}/api/facilities?${params.toString()}`,
    { signal }
  );

  if (!response.ok) {
    throw new Error(
      await parseApiError(
        response,
        `Backend returned status ${response.status}`
      )
    );
  }

  return response.json() as Promise<FetchFacilitiesResponse>;
}

export async function fetchFacilityById(
  id: string | number,
  signal?: AbortSignal
): Promise<Facility> {
  const response = await fetch(`${API_BASE_URL}/api/facilities/${id}`, {
    signal,
  });

  if (response.status === 404) {
    throw new Error("NOT_FOUND");
  }

  if (!response.ok) {
    throw new Error(
      await parseApiError(
        response,
        `Failed to fetch facility details (status ${response.status})`
      )
    );
  }

  const data = (await response.json()) as { facility: Facility };
  return data.facility;
}

export async function createFacility(
  payload: FacilityPayload,
  token: string
): Promise<{ message: string; facility: Facility }> {
  const response = await fetch(`${API_BASE_URL}/api/facilities`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    throw new Error(
      await parseApiError(
        response,
        "Unable to register facility. Please verify all required fields."
      )
    );
  }

  return response.json() as Promise<{ message: string; facility: Facility }>;
}

export async function updateFacility(
  id: string | number,
  payload: FacilityPayload,
  token: string
): Promise<{ message: string; facility: Facility }> {
  const response = await fetch(`${API_BASE_URL}/api/facilities/${id}`, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    throw new Error(
      await parseApiError(
        response,
        "Unable to update facility details. Please check your inputs."
      )
    );
  }

  return response.json() as Promise<{ message: string; facility: Facility }>;
}

export async function fetchOwnerFacilities(
  token: string,
  signal?: AbortSignal
): Promise<FetchFacilitiesResponse> {
  const response = await fetch(`${API_BASE_URL}/api/owner/facilities`, {
    headers: {
      Authorization: `Bearer ${token}`,
    },
    signal,
  });

  if (!response.ok) {
    throw new Error(
      await parseApiError(response, "Unable to load your registered facilities.")
    );
  }

  return response.json() as Promise<FetchFacilitiesResponse>;
}
