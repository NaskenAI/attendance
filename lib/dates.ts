/** For the few things that belong to no project, such as the audit log. Everything else uses its project's. */
export const APP_TIME_ZONE = "Asia/Kolkata";

/** Names a timezone by its place, such as "Kolkata time". Initials such as "IST" mean several zones. */
export function zoneName(timeZone: string) {
  return timeZone === "UTC" ? "UTC" : `${timeZone.split("/").at(-1)!.replaceAll("_", " ")} time`;
}

/** Formats an instant as "16 Dec 2026" in the given timezone. */
export function formatDate(instant: string | Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    day: "numeric",
    month: "short",
    year: "numeric",
  }).formatToParts(new Date(instant));
  const part = (type: string) => parts.find((p) => p.type === type)?.value;
  return `${part("day")} ${part("month")} ${part("year")}`;
}

/** Formats an instant as "16 Dec 2026, 9:30 am", for a table that names the timezone once. */
export function formatMoment(instant: string | Date, timeZone: string) {
  const time = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit" });
  return `${formatDate(instant, timeZone)}, ${formatTime(time.format(new Date(instant)))}`;
}

/** Formats an instant as "16 Dec 2026, 2:05 pm Kolkata time". */
export function formatDateTime(instant: string | Date, timeZone: string) {
  return `${formatMoment(instant, timeZone)} ${zoneName(timeZone)}`;
}

/** Formats a calendar date such as "2026-12-16", which has no timezone. */
export function formatDay(date: string) {
  return formatDate(`${date}T00:00:00Z`, "UTC");
}

/** Today's calendar date, such as "2026-12-16", in the given timezone. */
export function todayIn(timeZone: string, now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const part = (type: string) => parts.find((p) => p.type === type)?.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}

/** Moves a calendar date by whole days. */
export function addDays(date: string, days: number) {
  const moved = new Date(`${date}T00:00:00Z`);
  moved.setUTCDate(moved.getUTCDate() + days);
  return moved.toISOString().slice(0, 10);
}

/** Formats a calendar date as "Wed 9 Dec", for dates near today. */
export function formatWeekday(date: string) {
  const weekday = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "short" }).format(new Date(`${date}T00:00:00Z`));
  return `${weekday} ${formatDay(date).split(" ").slice(0, 2).join(" ")}`;
}

/** Formats the week starting on a Monday as "14–20 Dec 2026". */
export const formatWeek = (monday: string) => formatRange(monday, addDays(monday, 6));

/** Formats two dates as "14–20 Dec 2026", without repeating what they share. */
export function formatRange(from: string, to: string) {
  const first = formatDay(from).split(" ");
  const last = formatDay(to);
  const [, month, year] = last.split(" ");
  if (first[2] !== year) return `${first.join(" ")} – ${last}`;
  if (first[1] !== month) return `${first[0]} ${first[1]} – ${last}`;
  return `${first[0]}–${last}`;
}

/** Formats the month containing a date as "Dec 2026". */
export function formatMonth(date: string) {
  return formatDay(date).split(" ").slice(1).join(" ");
}

/** Formats a time such as "17:09" as "5:09 pm". */
export function formatTime(time: string) {
  const [hours, minutes] = time.split(":");
  const hour = Number(hours);
  return `${hour % 12 || 12}:${minutes} ${hour < 12 ? "am" : "pm"}`;
}

/** The name a meeting gets by default. The SQL function meeting_name has the same rule. */
export function meetingName(date: string, time: string) {
  return `${formatDay(date)}, ${formatTime(time)}`;
}

/** The current date and time in a timezone, as form fields expect them. */
export function nowIn(timeZone: string, now = new Date()) {
  const time = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit" }).format(now);
  return { date: todayIn(timeZone, now), time };
}

/** The instant at which a wall-clock date and time happen in a time zone. */
export function zonedInstant(date: string, time: string, timeZone: string) {
  const guess = new Date(`${date}T${time.slice(0, 5)}:00Z`);
  const offset = (at: Date) => {
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat("en-GB", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
        .formatToParts(at)
        .map(({ type, value }) => [type, value]),
    );
    return Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute)) - at.getTime();
  };
  // Twice, so a date on which the clocks change still lands right.
  const first = new Date(guess.getTime() - offset(guess));
  return new Date(guess.getTime() - offset(first));
}

/** A zone's short name at an instant, such as "IST", "GMT" or "EST", or "GMT+9" where there is no better one. */
export function shortZone(timeZone: string, at: Date) {
  const names = ["en-US", "en-GB", "en-IN"].map(
    (locale) => new Intl.DateTimeFormat(locale, { timeZone, timeZoneName: "short" }).formatToParts(at).find(({ type }) => type === "timeZoneName")?.value ?? "",
  );
  return names.find((name) => !/^(GMT|UTC)[+-]/.test(name)) ?? names[0];
}

/**
 * A project's meeting time for the viewer: in their own zone, with the project's own time and zone in brackets
 * when the two differ, such as "7:30 pm (6:00 am IST)". The day is left out; when it differs, the viewer's day is added.
 */
export function timeForViewer(date: string, time: string, projectZone: string, viewerZone: string) {
  if (projectZone === viewerZone) return formatTime(time);
  const at = zonedInstant(date, time, projectZone);
  const local = nowIn(viewerZone, at);
  if (local.time === time.slice(0, 5)) return formatTime(time);
  const day = local.date === date ? "" : `${formatWeekday(local.date)} `;
  return `${day}${formatTime(local.time)} (${formatTime(time)} ${shortZone(projectZone, at)})`;
}
