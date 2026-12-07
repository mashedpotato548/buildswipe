// Dates are stored in UTC and shown in UTC, so every user (and every test)
// sees the same day whatever the time zone of the server or the browser.

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const twoDigits = (value: number) => String(value).padStart(2, "0");

/** 2026-11-28T14:05:00Z -> "28 Nov 2026" */
export function formatDate(date: Date): string {
  return `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

/** 2026-11-28T14:05:00Z -> "28 Nov 2026, 14:05 UTC" */
export function formatDateTime(date: Date): string {
  return `${formatDate(date)}, ${twoDigits(date.getUTCHours())}:${twoDigits(date.getUTCMinutes())} UTC`;
}
