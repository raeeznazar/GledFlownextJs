export const CommonErrorCode = {
  BadRequest: 'BAD_REQUEST',
  ValidationFailed: 'VALIDATION_FAILED',
  PermissionDenied: 'PERMISSION_DENIED',
  InternalError: 'INTERNAL_ERROR',
} as const;

export interface IFieldError {
  readonly field: string;
  readonly code: string;
  readonly message: string;
}

/** Domain error mapped to the standard error envelope by the HTTP layer. */
export class ApiError extends Error {
  public readonly status: number;

  public readonly code: string;

  public readonly details: unknown;

  public constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const validationFailed = (details: readonly IFieldError[]): ApiError =>
  new ApiError(422, CommonErrorCode.ValidationFailed, 'Some fields need your attention.', details);

export const badRequest = (message: string, details?: readonly IFieldError[]): ApiError =>
  new ApiError(400, CommonErrorCode.BadRequest, message, details);
