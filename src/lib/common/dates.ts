const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Strict calendar check: 2026-02-30 and 2026-13-01 are rejected, not rolled over. */
export const isRealCalendarDate = (value: string): boolean => {
  const match = DATE_ONLY.exec(value);
  if (!match) {
    return false;
  }
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
};

/** The one clock the request path reads, so a single "now" can be passed around and mocked. */
export const currentTime = (): Date => new Date();
