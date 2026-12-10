/** Shared constants for the Dashboard module (spec section 9, DSH-01). */

export const DashboardPermission = {
  View: 'dashboard:view',
} as const;

export const AnalyticsPermission = {
  View: 'analytics:view',
} as const;

/** [D-37] Proposed, unconfirmed: KPI arrows compare with yesterday up to the same time of day. */
export const CompareMode = {
  PreviousDay: 'previous_day',
  SameDayLastWeek: 'same_day_last_week',
  None: 'none',
} as const;
export type TCompareMode = (typeof CompareMode)[keyof typeof CompareMode];
export const DEFAULT_COMPARE_MODE = CompareMode.PreviousDay;

/** Spec 9: the summary is cached for 30 seconds and invalidated on any transaction write. */
export const SUMMARY_CACHE_TTL_MS = 30 * 1000;
export const SUMMARY_CACHE_MAX_ENTRIES = 500;
/** Percentage changes are rounded to this many decimals (ROUND_HALF_UP). */
export const CHANGE_PCT_DECIMALS = 1;
