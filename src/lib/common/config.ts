/**
 * Typed environment configuration. Every value has a default and an invalid or missing
 * variable falls back to it. Values are read on each call (not cached) so tests and
 * per-deployment overrides take effect without a restart of the module graph.
 */

const HOUR_MS = 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;

export const CONFIG_DEFAULTS = {
  /** Spec says 24 h; offline mobile queues need longer, hence 7 days. */
  idempotencyTtlHours: 24 * 7,
  exportMaxRows: 50_000,
  exportPageSize: 1000,
  futureToleranceMinutes: 5,
  maxTotal: '9999999999.99',
  maxCsvValues: 100,
  importMaxRows: 500,
  importMaxFileBytes: 2 * 1024 * 1024,
  /** Total size a workbook may expand to once unzipped (guards against zip bombs). */
  importMaxUncompressedBytes: 50 * 1024 * 1024,
  /** Most master-data rows loaded per table to resolve names in an import. */
  importLookupMaxRows: 50_000,
  /** Most categories, subcategories and customers one import may create. */
  importMaxNewMasterData: 100,
  importMaxPerWindow: 10,
  importWindowSeconds: 60,
  maxDevicesPerUser: 10,
  /** Longest analytics date range (about five years, so the Analytics "Last 5 years" filter works). */
  analyticsMaxRangeDays: 1830,
  reportExportMaxPerWindow: 20,
  reportExportWindowSeconds: 60,
} as const;

type TEnv = Readonly<Record<string, string | undefined>>;

const positiveNumber = (raw: string | undefined, fallback: number): number => {
  if (raw === undefined || raw.trim() === '') {
    return fallback;
  }
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? value : fallback;
};

const positiveInteger = (raw: string | undefined, fallback: number): number => {
  const value = positiveNumber(raw, fallback);
  return Number.isInteger(value) ? value : fallback;
};

const decimalString = (raw: string | undefined, fallback: string): string =>
  raw !== undefined && /^\d{1,12}(\.\d{1,2})?$/.test(raw.trim()) && Number(raw) > 0
    ? raw.trim()
    : fallback;

export interface ITransactionConfig {
  /** How long an Idempotency-Key (and its stored response) is kept, in ms. */
  readonly idempotencyTtlMs: number;
  /** Synchronous export ceiling. */
  readonly exportMaxRows: number;
  readonly exportPageSize: number;
  /** Clock-skew allowance for `occurredAt` in the future, in ms. */
  readonly futureToleranceMs: number;
  /** Largest allowed transaction total (decimal string). */
  readonly maxTotal: string;
  /** Cap on comma-separated filter values (`type=a,b,...`). */
  readonly maxCsvValues: number;
  /** Most data rows one bulk import file may contain. */
  readonly importMaxRows: number;
  /** Largest accepted bulk import file, in bytes. */
  readonly importMaxFileBytes: number;
  readonly importMaxUncompressedBytes: number;
  readonly importLookupMaxRows: number;
  readonly importMaxNewMasterData: number;
  /** Per-user limit on import requests (dry runs included) per window. */
  readonly importMaxPerWindow: number;
  readonly importWindowMs: number;
}

export function readTransactionConfig(env: TEnv = process.env): ITransactionConfig {
  return {
    idempotencyTtlMs:
      positiveNumber(env['IDEMPOTENCY_KEY_TTL_HOURS'], CONFIG_DEFAULTS.idempotencyTtlHours) *
      HOUR_MS,
    exportMaxRows: positiveInteger(
      env['TRANSACTION_EXPORT_MAX_ROWS'],
      CONFIG_DEFAULTS.exportMaxRows,
    ),
    exportPageSize: positiveInteger(
      env['TRANSACTION_EXPORT_PAGE_SIZE'],
      CONFIG_DEFAULTS.exportPageSize,
    ),
    futureToleranceMs:
      positiveNumber(
        env['TRANSACTION_FUTURE_TOLERANCE_MINUTES'],
        CONFIG_DEFAULTS.futureToleranceMinutes,
      ) * MINUTE_MS,
    maxTotal: decimalString(env['TRANSACTION_MAX_TOTAL'], CONFIG_DEFAULTS.maxTotal),
    maxCsvValues: positiveInteger(env['FILTER_MAX_CSV_VALUES'], CONFIG_DEFAULTS.maxCsvValues),
    importMaxRows: positiveInteger(
      env['TRANSACTION_IMPORT_MAX_ROWS'],
      CONFIG_DEFAULTS.importMaxRows,
    ),
    importMaxFileBytes: positiveInteger(
      env['TRANSACTION_IMPORT_MAX_FILE_BYTES'],
      CONFIG_DEFAULTS.importMaxFileBytes,
    ),
    importMaxUncompressedBytes: positiveInteger(
      env['TRANSACTION_IMPORT_MAX_UNCOMPRESSED_BYTES'],
      CONFIG_DEFAULTS.importMaxUncompressedBytes,
    ),
    importLookupMaxRows: positiveInteger(
      env['TRANSACTION_IMPORT_LOOKUP_MAX_ROWS'],
      CONFIG_DEFAULTS.importLookupMaxRows,
    ),
    importMaxNewMasterData: positiveInteger(
      env['TRANSACTION_IMPORT_MAX_NEW_MASTER_DATA'],
      CONFIG_DEFAULTS.importMaxNewMasterData,
    ),
    importMaxPerWindow: positiveInteger(
      env['TRANSACTION_IMPORT_MAX_PER_WINDOW'],
      CONFIG_DEFAULTS.importMaxPerWindow,
    ),
    importWindowMs:
      positiveInteger(
        env['TRANSACTION_IMPORT_WINDOW_SECONDS'],
        CONFIG_DEFAULTS.importWindowSeconds,
      ) * 1000,
  };
}

export interface IAnalyticsConfig {
  /**
   * [D-15] Item cost/profit is exposed only when the business has approved cost snapshots.
   * Unconfirmed in the spec, so the default is off (cost, profit and margin are null).
   */
  readonly costEnabled: boolean;
  /** Longest custom/preset range (in days) the summary, breakdown, items and insights accept. */
  readonly maxRangeDays: number;
}

export function readAnalyticsConfig(env: TEnv = process.env): IAnalyticsConfig {
  return {
    costEnabled: env['ANALYTICS_COST_ENABLED']?.trim().toLowerCase() === 'true',
    maxRangeDays: positiveInteger(
      env['ANALYTICS_MAX_RANGE_DAYS'],
      CONFIG_DEFAULTS.analyticsMaxRangeDays,
    ),
  };
}

export interface IReportConfig {
  /** Report downloads one user may start per window (RPT-02 renders are CPU heavy). */
  readonly exportMaxPerWindow: number;
  readonly exportWindowMs: number;
}

export function readReportConfig(env: TEnv = process.env): IReportConfig {
  return {
    exportMaxPerWindow: positiveInteger(
      env['REPORT_EXPORT_MAX_PER_WINDOW'],
      CONFIG_DEFAULTS.reportExportMaxPerWindow,
    ),
    exportWindowMs:
      positiveNumber(
        env['REPORT_EXPORT_WINDOW_SECONDS'],
        CONFIG_DEFAULTS.reportExportWindowSeconds,
      ) * 1000,
  };
}

export interface INotificationConfig {
  /** Active push devices one user may hold; registering another is refused until one is removed. */
  readonly maxDevicesPerUser: number;
}

export function readNotificationConfig(env: TEnv = process.env): INotificationConfig {
  return {
    maxDevicesPerUser: positiveInteger(
      env['NOTIFICATIONS_MAX_DEVICES_PER_USER'],
      CONFIG_DEFAULTS.maxDevicesPerUser,
    ),
  };
}
