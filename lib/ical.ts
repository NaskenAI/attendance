import { addDays } from "@/lib/dates";

/** What the calendar_feed function returns. Times are in UTC, such as "2026-12-16T04:00:00Z". */
export type FeedItem = {
  kind: "event" | "to_do" | "meeting";
  id: string;
  title: string | null;
  project: string | null;
  start: string | null;
  end: string | null;
  day: string | null;
  last_day: string | null;
  note: string | null;
  location: string | null;
};

/** A comma, semicolon, backslash or new line would otherwise end the value or start another. */
const escape = (text: string) => text.replace(/[\\;,]/g, "\\$&").replace(/\r\n?|\n/g, "\\n");

/** Lines may have at most 75 bytes. What is left goes on lines that start with a space. */
function fold(line: string) {
  const lines: string[] = [];
  let current = "";
  let size = 0;
  for (const character of line) {
    const bytes = Buffer.byteLength(character);
    if (size + bytes > 75) {
      lines.push(current);
      current = " ";
      size = 1;
    }
    current += character;
    size += bytes;
  }
  return [...lines, current].join("\r\n");
}

const moment = (utc: string) => utc.replace(/[-:]/g, "");
const day = (date: string) => date.replaceAll("-", "");

/** Meetings have no end in this app, and calendars hide what takes no time. */
const MEETING = "PT30M";

function toEvent({ kind, id, title, project, start, end, day: first, last_day, note, location }: FeedItem, now: string) {
  const name = kind === "meeting" ? `${project} meeting` : kind === "to_do" ? `To do: ${title}` : title!;
  const when = start
    ? [`DTSTART:${moment(start)}`, end ? `DTEND:${moment(end)}` : `DURATION:${MEETING}`]
    : // The end of whole days is the day after the last one.
      [`DTSTART;VALUE=DATE:${day(first!)}`, `DTEND;VALUE=DATE:${day(addDays(last_day ?? first!, 1))}`];
  return [
    "BEGIN:VEVENT",
    `UID:${kind}-${id.replaceAll(" ", "-")}@attendance`,
    `DTSTAMP:${now}`,
    ...when,
    `SUMMARY:${escape(name)}`,
    ...(location ? [`LOCATION:${escape(location)}`] : []),
    ...(note ? [`DESCRIPTION:${escape(note)}`] : []),
    // A date to remember does not make someone busy.
    `TRANSP:${kind === "to_do" ? "TRANSPARENT" : "OPAQUE"}`,
    "END:VEVENT",
  ];
}

/** The items as an iCalendar file (RFC 5545), which Google Calendar, Outlook and Apple Calendar can subscribe to. */
export function toICalendar(items: FeedItem[], now = new Date()) {
  const stamp = moment(`${now.toISOString().slice(0, 19)}Z`);
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Nasken AI//Attendance//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "X-WR-CALNAME:Attendance",
    "REFRESH-INTERVAL;VALUE=DURATION:PT1H",
    ...items.flatMap((item) => toEvent(item, stamp)),
    "END:VCALENDAR",
    "",
  ]
    .map(fold)
    .join("\r\n");
}
