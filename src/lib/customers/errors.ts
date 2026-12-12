import { ApiError } from "../common/errors";

import { CustomerErrorCode, PHONE_UNIQUE_INDEX } from "./constants";

export const customerNotFound = (): ApiError =>
  new ApiError(404, CustomerErrorCode.CustomerNotFound, "Customer not found.");

export const phoneTaken = (existingCustomerId: string | null): ApiError =>
  new ApiError(
    409,
    CustomerErrorCode.CustomerPhoneTaken,
    "A customer with this phone number already exists.",
    { existingCustomerId },
  );

export const alreadyInactive = (): ApiError =>
  new ApiError(
    409,
    CustomerErrorCode.CustomerAlreadyInactive,
    "The customer is already inactive.",
  );

export const alreadyActive = (): ApiError =>
  new ApiError(
    409,
    CustomerErrorCode.CustomerAlreadyActive,
    "The customer is already active.",
  );

function collectText(error: unknown, depth = 0): string {
  if (!error || typeof error !== "object" || depth > 4) {
    return "";
  }
  const { message, cause, code, constraint } = error as Record<string, unknown>;
  const own = [message, code, constraint]
    .filter((part) => typeof part === "string")
    .join(" ");
  return `${own} ${collectText(cause, depth + 1)}`;
}

/** True when the error is the phone unique index (a request that lost a race). */
export const isPhoneUniqueViolation = (error: unknown): boolean => {
  const text = collectText(error);
  return (
    /23505|duplicate key|unique/i.test(text) &&
    text.includes(PHONE_UNIQUE_INDEX)
  );
};

export const customerInUse = (): ApiError =>
  new ApiError(
    409,
    CustomerErrorCode.CustomerInUse,
    "This customer has transactions and cannot be deleted. Deactivate it instead.",
  );
