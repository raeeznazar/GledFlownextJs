import axios, { AxiosError, type InternalAxiosRequestConfig } from "axios";
import { LOGIN_PATH } from "@/lib/auth/safe-next-path";
import { useAuthStore } from "@/stores/auth-store";
import type { ApiResponse, AuthSessionResponse } from "@/types";
import { ApiRequestError } from "./api-error";
import { endpoints } from "./endpoints";

export const api = axios.create({
  baseURL: "/api",
  headers: { "Content-Type": "application/json" },
});

api.interceptors.request.use((config) => {
  const token = useAuthStore.getState().accessToken;
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

/** Backend envelope: `{ success: false, error: { code, message, details }, meta }`. */
export interface ApiErrorShape {
  success: false;
  error?: { code?: string; message?: string };
  message?: string;
  errors?: Record<string, string[]>;
  code?: string;
}

type RetriableConfig = InternalAxiosRequestConfig & { _retried?: boolean };

const AUTH_PATHS: string[] = [endpoints.login, endpoints.refresh, endpoints.logout];

// Refresh tokens rotate and reuse revokes the whole session family, so concurrent
// 401s must share one refresh call instead of each firing their own.
let refreshInFlight: Promise<string> | null = null;

function refreshAccessToken(): Promise<string> {
  refreshInFlight ??= axios
    .post<ApiResponse<AuthSessionResponse>>(`/api${endpoints.refresh}`)
    .then(({ data }) => {
      useAuthStore.getState().login(data.data);
      return data.data.accessToken;
    })
    .finally(() => {
      refreshInFlight = null;
    });
  return refreshInFlight;
}

/**
 * Rebuilds the in-memory session from the httpOnly refresh cookie (page load). Shares the
 * single-flight refresh, so concurrent callers and 401 retries cause one request. Failure
 * clears the session so guards can redirect to login.
 */
export async function restoreSession(): Promise<void> {
  try {
    await refreshAccessToken();
  } catch {
    useAuthStore.getState().clearSession();
  }
}

function endSession(): void {
  useAuthStore.getState().clearSession();
  if (typeof window === "undefined" || window.location.pathname === LOGIN_PATH) return;
  const target = `${window.location.pathname}${window.location.search}`;
  // A hard reload is intentional: it wipes in-memory state (query cache, tokens) for good.
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  window.location.assign(`${LOGIN_PATH}?next=${encodeURIComponent(target)}`);
}

api.interceptors.response.use(
  (response) => response,
  async (error: AxiosError<ApiErrorShape>) => {
    const original = error.config as RetriableConfig | undefined;
    const isAuthCall = AUTH_PATHS.some((p) => original?.url?.startsWith(p));

    if (error.response?.status === 401 && original && !original._retried && !isAuthCall) {
      original._retried = true;
      try {
        original.headers.Authorization = `Bearer ${await refreshAccessToken()}`;
        return api(original);
      } catch {
        endSession();
      }
    }

    const message =
      error.response?.data?.error?.message ??
      error.response?.data?.message ??
      error.message ??
      "Something went wrong";
    return Promise.reject(
      new ApiRequestError(message, {
        code: error.response?.data?.error?.code ?? error.response?.data?.code,
        status: error.response?.status,
        fieldErrors: error.response?.data?.errors,
      }),
    );
  }
);
