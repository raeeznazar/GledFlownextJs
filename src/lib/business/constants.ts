/** Business profile (spec section 12, BIZ-01..BIZ-03). business_settings is a singleton row. */

export const BusinessPermission = {
  Manage: 'settings:manage',
} as const;

export const MIN_NAME_LENGTH = 2;
/** The column allows 160; the API contract is 150. */
export const MAX_NAME_LENGTH = 150;
export const MAX_BUSINESS_TYPE_LENGTH = 50;
/** business_type has no closed list in this deployment model: a lowercase slug is accepted. */
export const BUSINESS_TYPE_PATTERN = /^[a-z][a-z0-9_]*$/;
export const CURRENCY_PATTERN = /^[A-Z]{3}$/;
export const MAX_TIMEZONE_LENGTH = 100;

export const BusinessErrorCode = {
  SettingsMissing: 'BUSINESS_SETTINGS_MISSING',
  AlreadySetup: 'BUSINESS_ALREADY_SETUP',
  TimezoneLocked: 'BUSINESS_TIMEZONE_LOCKED',
} as const;

export const BusinessAuditAction = {
  Updated: 'business.updated',
  SetupCompleted: 'business.setup_completed',
} as const;

export const BUSINESS_AUDIT_ENTITY = 'business_settings';
