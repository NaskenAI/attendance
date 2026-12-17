import { z } from "zod";
import { addDays, formatDay, formatRange } from "@/lib/dates";
import type { Sharing } from "@/lib/sharing";
import { daysIn, formatSpan, mondayOf, timeOf, type Range } from "@/lib/time";

export const kinds = { time: "Time", to_do: "To-dos", event: "Events", meeting: "Meetings", report: "Report due dates" } as const;
export type Kind = keyof typeof kinds;

/** One thing on the timeline, with only what the viewer may know about it. Times are in their own timezone. */
export type Item = {
  kind: Kind;
  id: string;
  own: boolean;
  /** Empty for the viewer's own items, and for what belongs to a project. */
  person_id: string | null;
  person: string | null;
  project_id: string | null;
  project: string | null;
  title: string | null;
  /** Such as "2026-12-16T09:30". Empty for something that takes up a day. */
  start: string | null;
  end: string | null;
  day: string | null;
  note: string | null;
  status: string | null;
  link: string | null;
  location?: string | null;
  /** Only for the viewer's own events: what the form needs to change one. */
  event?: { id: string; starts_on: string | null; ends_on: string | null; sharing: Sharing | null; shared_with: string[]; as_busy: boolean } | null;
};

export const views = { day: "Day", week: "Week" } as const;
export type View = keyof typeof views;

export type TimelineChoice = { view: View; date: string; project?: string; person?: string; kind?: Kind };
export const ME = "me";

/** Reads the page's address. Whatever is not valid falls back to today, the day view and no filter. */
export function parseTimeline(params: Record<string, string | string[] | undefined>, today: string): TimelineChoice {
  return z
    .object({
      view: z.enum(["day", "week"]).catch("day"),
      date: z.iso.date().catch(today),
      project: z.uuid().optional().catch(undefined),
      person: z.union([z.literal(ME), z.uuid()]).optional().catch(undefined),
      kind: z.enum(Object.keys(kinds) as [Kind, ...Kind[]]).optional().catch(undefined),
    })
    .parse(params);
}

export const rangeOf = ({ view, date }: Pick<TimelineChoice, "view" | "date">): Range =>
  view === "day" ? { from: date, to: date } : { from: mondayOf(date), to: addDays(mondayOf(date), 6) };

export const describeView = (choice: Pick<TimelineChoice, "view" | "date">) => {
  const { from, to } = rangeOf(choice);
  return from === to ? formatDay(from) : formatRange(from, to);
};

export function titleOf({ kind, title, project, status }: Item) {
  switch (kind) {
    case "time":
      return status === "break" ? "Break" : (project ?? title ?? "Working");
    case "to_do":
      return title ?? "To-do";
    case "event":
      return status === "busy" ? "Busy" : (title ?? "Event");
    case "meeting":
      return `${project} meeting`;
    case "report":
      return status === "team" ? `Weekly reports due, ${project}` : "My weekly report is due";
  }
}

const statuses: Record<string, string> = {
  running: "Still running",
  done: "Done",
  held: "Held",
  cancelled: "Cancelled",
  not_recorded: "Not recorded",
  scheduled: "Scheduled",
  due: "Not submitted yet",
  draft: "Draft",
  reopened: "Reopened",
  submitted: "Submitted",
  late: "Submitted late",
  missing: "Missing",
  optional: "Optional",
};
export const statusOf = ({ status }: Item) => (status ? statuses[status] : undefined);

/** When something happens, in words. */
export function whenOf({ start, end, day, kind, event }: Item) {
  if (!start && event?.starts_on && event.ends_on && event.ends_on !== event.starts_on) return formatRange(event.starts_on, event.ends_on);
  if (!start) return formatDay(day!);
  return `${formatDay(start.slice(0, 10))}, ${kind === "meeting" ? timeOf(start) : formatSpan(start, end)}`;
}

/** The viewer first, with everything that belongs to their projects, and then the others by name. */
export function toLanes(items: Item[], { project, person, kind }: Omit<TimelineChoice, "view" | "date">) {
  const shown = items.filter(
    (item) =>
      (!project || item.project_id === project) &&
      (!kind || item.kind === kind) &&
      (!person || (person === ME ? item.person_id === null : item.person_id === person)),
  );
  const others = new Map<string, { id: string; name: string; items: Item[] }>();
  for (const item of shown) {
    if (!item.person_id) continue;
    const lane = others.get(item.person_id) ?? { id: item.person_id, name: item.person ?? "Someone", items: [] };
    lane.items.push(item);
    others.set(item.person_id, lane);
  }
  return [
    ...(person && person !== ME ? [] : [{ id: ME, name: "Me", items: shown.filter(({ person_id }) => person_id === null) }]),
    ...[...others.values()].toSorted((a, b) => a.name.localeCompare(b.name)),
  ];
}
export type Lane = ReturnType<typeof toLanes>[number];

const DAY = 1440;
/** A meeting has no end, so it gets room for its name. So does a short item. */
const MEETING = 90;
const SMALLEST = 45;

const minuteOn = (day: string, local: string) =>
  local.slice(0, 10) < day ? 0 : local.slice(0, 10) > day ? DAY : Number(local.slice(11, 13)) * 60 + Number(local.slice(14, 16));

/** Places the items of one day on rows, so that none covers another. Minutes count from midnight. */
export function placeOnDay(items: Item[], day: string, now: string) {
  const ends: number[] = [];
  return items
    .filter((item) => item.start !== null)
    .map((item) => {
      const from = minuteOn(day, item.start!);
      const to = item.kind === "meeting" ? from + MEETING : minuteOn(day, item.end ?? now);
      return { item, from, to: Math.max(to, from) };
    })
    .filter(({ item, from, to }) => from < DAY && (to > from || item.start!.slice(0, 10) === day))
    .toSorted((a, b) => a.from - b.from || b.to - a.to)
    .map(({ item, from, to }) => {
      const width = Math.max(to - from, SMALLEST);
      const start = Math.min(from, DAY - width);
      const free = ends.findIndex((end) => end <= start);
      const row = free === -1 ? ends.length : free;
      ends[row] = start + width;
      return { item, row, start, width };
    });
}

/** What touches a day, with what takes the whole day first. */
export const itemsOn = (items: Item[], day: string, now: string) =>
  items.filter(({ day: whole, start, end, status }) =>
    start
      ? // Something that ends at midnight does not reach into the next day.
        start.slice(0, 10) === day || (start.slice(0, 10) < day && (end ?? (status === "running" ? now : start)) > `${day}T00:00`)
      : whole === day,
  );

export const weekDays = (date: string) => daysIn(rangeOf({ view: "week", date }));
