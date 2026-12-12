/** Minimal server-side logger so call sites do not use console directly. */
export const logger = {
  info(message: string, meta?: Record<string, unknown>): void {
    console.info(message, meta ?? "");
  },
  warn(message: string, meta?: Record<string, unknown>): void {
    console.warn(message, meta ?? "");
  },
  error(message: string, error?: unknown): void {
    console.error(message, error ?? "");
  },
};
