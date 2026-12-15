const JST_OFFSET_MS = 9 * 60 * 60 * 1000;

function toJstWallDate(now: Date): Date {
  return new Date(now.getTime() + JST_OFFSET_MS);
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/**
 * Format a `Date` as `"YYYY-MM-DD"` in Asia/Tokyo (UTC+9; no DST).
 */
export function getJstDateString(now: Date): string {
  const jst = toJstWallDate(now);
  const year = jst.getUTCFullYear();
  const month = pad2(jst.getUTCMonth() + 1);
  const day = pad2(jst.getUTCDate());
  return `${year}-${month}-${day}`;
}

/**
 * Convert an ISO timestamp string to `"YYYY-MM-DD"` in Asia/Tokyo.
 * Returns `""` for missing or invalid timestamps.
 */
export function toJstDateString(iso: string | null | undefined): string {
  if (!iso) return "";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return "";
  return getJstDateString(parsed);
}

/**
 * True if `now` falls on Saturday or Sunday in Asia/Tokyo.
 */
export function isJstWeekend(now: Date): boolean {
  const day = toJstWallDate(now).getUTCDay();
  return day === 0 || day === 6;
}

/**
 * Half-open `[start, end)` UTC ISO bounds covering the Asia/Tokyo calendar day
 * containing `now`, plus that JST date string (`"YYYY-MM-DD"`).
 */
export function getJstDayRange(now: Date): { date: string; start: string; end: string } {
  const jst = toJstWallDate(now);
  const year = jst.getUTCFullYear();
  const month = jst.getUTCMonth();
  const day = jst.getUTCDate();

  const startMs = Date.UTC(year, month, day, 0, 0, 0) - JST_OFFSET_MS;
  const endMs = Date.UTC(year, month, day + 1, 0, 0, 0) - JST_OFFSET_MS;

  return {
    date: getJstDateString(now),
    start: new Date(startMs).toISOString(),
    end: new Date(endMs).toISOString(),
  };
}

/**
 * Half-open `[start, end)` UTC ISO bounds and English `"Month YYYY"` label
 * for the Asia/Tokyo calendar month immediately preceding `now`.
 */
export function getPreviousJstMonthRange(now: Date): { start: string; end: string; label: string } {
  const jst = toJstWallDate(now);
  const year = jst.getUTCFullYear();
  const month = jst.getUTCMonth();

  const startMs = Date.UTC(year, month - 1, 1, 0, 0, 0) - JST_OFFSET_MS;
  const endMs = Date.UTC(year, month, 1, 0, 0, 0) - JST_OFFSET_MS;

  const label = new Date(Date.UTC(year, month - 1, 1)).toLocaleString("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

  return {
    start: new Date(startMs).toISOString(),
    end: new Date(endMs).toISOString(),
    label,
  };
}
