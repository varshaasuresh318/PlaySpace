import { API_BASE_URL } from "./facilities";

export interface AuthUser {
  id: number;
  full_name: string;
  email: string;
  role: "player" | "owner";
}

export interface AuthResponse {
  message: string;
  token: string;
  user: AuthUser;
}

export interface SignUpPayload {
  full_name: string;
  email: string;
  role: "player" | "owner";
  password: string;
}

export interface LoginPayload {
  email: string;
  password: string;
}

async function parseAuthError(
  response: Response,
  fallback: string
): Promise<string> {
  try {
    const data = (await response.json()) as { detail?: string };
    if (typeof data.detail === "string" && data.detail.trim()) {
      return data.detail;
    }
  } catch {
    // Ignore parse error
  }
  return fallback;
}

export async function signupUser(payload: SignUpPayload): Promise<AuthResponse> {
  const response = await fetch(`${API_BASE_URL}/api/auth/signup`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    throw new Error(
      await parseAuthError(response, "Unable to create account.")
    );
  }

  return response.json() as Promise<AuthResponse>;
}

export async function loginUser(payload: LoginPayload): Promise<AuthResponse> {
  const response = await fetch(`${API_BASE_URL}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    throw new Error(await parseAuthError(response, "Invalid email or password."));
  }

  return response.json() as Promise<AuthResponse>;
}

export async function fetchCurrentUser(token: string): Promise<AuthUser> {
  const response = await fetch(`${API_BASE_URL}/api/auth/me`, {
    headers: { Authorization: `Bearer ${token}` },
  });

  if (!response.ok) {
    throw new Error("Session expired");
  }

  const data = (await response.json()) as { user: AuthUser };
  return data.user;
}

export async function logoutUser(token: string): Promise<void> {
  await fetch(`${API_BASE_URL}/api/auth/logout`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
  });
}
