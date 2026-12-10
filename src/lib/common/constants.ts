/** Used only when no business_settings row exists yet. */
export const FALLBACK_TIMEZONE = 'Asia/Kolkata';

export const EntityStatus = {
  Active: 'active',
  Inactive: 'inactive',
} as const;
export type TEntityStatus = (typeof EntityStatus)[keyof typeof EntityStatus];

/** `status` list filter: an entity status or every status. */
export const StatusFilter = {
  ...EntityStatus,
  All: 'all',
} as const;
export type TStatusFilter = (typeof StatusFilter)[keyof typeof StatusFilter];

/** audit_logs.platform is varchar(32) (see contract.prisma); values are clamped to fit. */
export const AUDIT_PLATFORM_MAX_LENGTH = 32;
/** Longest textual IP (IPv6 with an embedded IPv4 tail, e.g. ::ffff:255.255.255.255). */
export const AUDIT_IP_MAX_LENGTH = 45;
