/** Formats an instant as "16 Dec 2026" in the given timezone. */
export function formatDate(instant: string | Date, timeZone = "Asia/Kolkata") {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    day: "numeric",
    month: "short",
    year: "numeric",
  }).formatToParts(new Date(instant));
  const part = (type: string) => parts.find((p) => p.type === type)?.value;
  return `${part("day")} ${part("month")} ${part("year")}`;
}

/** Formats an instant as "16 Dec 2026, 14:05" in the given timezone. */
export function formatDateTime(instant: string | Date, timeZone = "Asia/Kolkata") {
  const time = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit" });
  return `${formatDate(instant, timeZone)}, ${time.format(new Date(instant))}`;
}

/** Formats a calendar date such as "2026-12-16", which has no timezone. */
export function formatDay(date: string) {
  return formatDate(`${date}T00:00:00Z`, "UTC");
}
