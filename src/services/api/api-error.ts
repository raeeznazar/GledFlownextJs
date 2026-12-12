const PERMISSION_DENIED_CODE = "PERMISSION_DENIED";
const FORBIDDEN_STATUS = 403;

/** An API failure that keeps the envelope's `error.code` and the HTTP status next to the message. */
export class ApiRequestError extends Error {
  readonly code: string | undefined;
  readonly status: number | undefined;
  /** Per-field validation codes from the envelope's `errors` (e.g. `currentPassword: ["INCORRECT"]`). */
  readonly fieldErrors: Record<string, string[]> | undefined;

  constructor(
    message: string,
    {
      code,
      status,
      fieldErrors,
    }: { code?: string; status?: number; fieldErrors?: Record<string, string[]> } = {},
  ) {
    super(message);
    this.name = "ApiRequestError";
    this.code = code;
    this.status = status;
    this.fieldErrors = fieldErrors;
  }
}

/** True when the API refused the call because the user lacks the permission (never retry it). */
export function isPermissionDenied(error: unknown): boolean {
  return (
    error instanceof ApiRequestError &&
    (error.code === PERMISSION_DENIED_CODE || error.status === FORBIDDEN_STATUS)
  );
}
