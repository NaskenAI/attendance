import { z } from "zod";
import { addDays, formatDay, formatRange, formatMonth, formatTime, formatWeek } from "@/lib/dates";

// Working with time that was tracked: ranges, totals and averages. Everything
// is in whole minutes. The database has already split it into calendar days.

export const sharingLevels = {
  private: "Only me",
  team: "My project team",
  people: "Chosen people",
  everyone: "Everyone at Nasken",
} as const;
export type Sharing = keyof typeof sharingLevels;

/** What time counts against: a project or one of the person's own labels. */
export type Target = { project_id: string | null; label_id: string | null };
export type DayMinutes = { day: string; minutes: number };

/** One of the viewer's own entries. `start` and `end` are as their clock shows them, such as "2026-12-16T09:30". */
export type MyEntry = Target & {
  id: string;
  kind: "work" | "break";
  start: string;
  /** Empty while it is running. */
  end: string | null;
  note: string | null;
  manual: boolean;
  edited: boolean;
  locked: boolean;
  sharing: Sharing | null;
  shared_with: string[];
  days: DayMinutes[];
};

export type MyTime = {
  timezone: string;
  entries: MyEntry[];
  /** From the first work to the last in each shift that starts in the range. */
  shifts: { start: string; end: string | null }[];
  /** Everything this person ever tracked time on, oldest first. */
  things: (Target & { name: string })[];
};

export type Clock = {
  timezone: string;
  now: string;
  worked_today: number;
  running:
    | (Target & { kind: "work" | "break"; note: string | null; started: string; shift_started: string; forgotten: boolean })
    | null;
  last: Target | null;
  projects: { id: string; name: string }[];
  labels: { id: string; name: string }[];
};

export type ProjectTime = {
  people: { id: string; name: string }[];
  projects: { id: string; name: string }[];
  days: (DayMinutes & { person: string; project: string })[];
};

export type ProjectEntry = {
  id: string;
  person_id: string;
  person: string;
  project_id: string;
  project: string;
  start: string;
  end: string;
  timezone: string;
  minutes: number;
  note: string | null;
  manual: boolean;
  edited: boolean;
  locked: boolean;
  unlocked: boolean;
  own: boolean;
};

export type SharedEntry = { id: string; person: string; project: string | null; start: string; end: string; minutes: number; note: string | null };

// One value for each choice in a list -------------------------------------------

export const BREAK = "break";

/** A target as one value for a list, such as "project:…". */
export const targetKey = ({ project_id, label_id }: Target) =>
  project_id ? `project:${project_id}` : label_id ? `label:${label_id}` : BREAK;

const targetSchema = z.string().regex(/^(project|label):/).transform((key) => key.split(":")).pipe(z.tuple([z.enum(["project", "label"]), z.uuid()]));

/** The reverse of targetKey. Null for a break, or for anything else that is not a target. */
export function parseTarget(key: string): Target | null {
  const parsed = targetSchema.safeParse(key);
  if (!parsed.success) return null;
  const [kind, id] = parsed.data;
  return { project_id: kind === "project" ? id : null, label_id: kind === "label" ? id : null };
}

export type TimeOptions = Pick<Clock, "projects" | "labels">;

/** What someone can choose from, as options of a list. */
export const targetOptions = ({ projects, labels }: TimeOptions) => [
  ...projects.map(({ id, name }) => ({ value: `project:${id}`, label: name })),
  ...labels.map(({ id, name }) => ({ value: `label:${id}`, label: name })),
];

// Words --------------------------------------------------------------------------

/** "7 h 5 min". A minus sign is written out only where a difference is shown. */
export function formatMinutes(minutes: number) {
  const whole = Math.round(Math.abs(minutes));
  const hours = Math.floor(whole / 60);
  const rest = whole % 60;
  if (hours === 0) return `${rest} min`;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

export function formatDifference(minutes: number, more = "more", less = "less") {
  const whole = Math.round(minutes);
  return whole === 0 ? "The same" : `${formatMinutes(whole)} ${whole > 0 ? more : less}`;
}

/** Hours for a spreadsheet, such as 7.08. */
export const toHours = (minutes: number) => Math.round((minutes / 60) * 100) / 100;

/** Minutes after midnight as "5:09 pm". Past midnight it starts again. */
export function formatClock(minutes: number) {
  const whole = ((Math.round(minutes) % 1440) + 1440) % 1440;
  return formatTime(`${String(Math.floor(whole / 60)).padStart(2, "0")}:${String(whole % 60).padStart(2, "0")}`);
}

/** The time of day in "2026-12-16T09:30". */
export const timeOf = (local: string) => formatTime(local.slice(11));

/** "9:30 am – 1:00 pm", with the day of the end when it is another one. */
export function formatSpan(start: string, end: string | null) {
  if (!end) return `${timeOf(start)} – now`;
  return `${timeOf(start)} – ${timeOf(end)}${end.slice(0, 10) === start.slice(0, 10) ? "" : `, ${formatDay(end.slice(0, 10))}`}`;
}

// Ranges -------------------------------------------------------------------------

export const myRanges = {
  today: "Today",
  "this-week": "This week",
  "this-month": "This month",
  "last-month": "Last month",
  custom: "Custom dates",
} as const;

export const teamRanges = {
  "this-week": "This week",
  "last-week": "Last week",
  "this-month": "This month",
  "last-month": "Last month",
  custom: "Custom dates",
} as const;

const LONGEST = 366;
const optionalDate = z.iso.date().optional().catch(undefined);

const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
export const mondayOf = (day: string) => addDays(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7));
const firstOfMonth = (day: string) => `${day.slice(0, 7)}-01`;
const lastOfMonth = (day: string) => addDays(firstOfMonth(addDays(firstOfMonth(day), 31)), -1);

export type Range = { from: string; to: string };
export type RangeChoice = Range & { period: string };

function datesFor(period: string, today: string): Range {
  const month = firstOfMonth(today);
  switch (period) {
    case "today":
      return { from: today, to: today };
    case "last-week":
      return { from: addDays(mondayOf(today), -7), to: addDays(mondayOf(today), -1) };
    case "this-month":
      return { from: month, to: lastOfMonth(today) };
    case "last-month":
      return { from: firstOfMonth(addDays(month, -1)), to: addDays(month, -1) };
    default:
      return { from: mondayOf(today), to: addDays(mondayOf(today), 6) };
  }
}

/** Reads the range from the address. Anything invalid becomes this week, and a custom range stops at a year. */
export function parseRange(
  params: Record<string, string | string[] | undefined>,
  options: Record<string, string>,
  today: string,
): RangeChoice {
  const { period, from, to } = z
    .object({ period: z.string().refine((value) => Object.hasOwn(options, value)).catch("this-week"), from: optionalDate, to: optionalDate })
    .parse(params);
  if (period !== "custom") return { period, ...datesFor(period, today) };
  const start = from ?? to ?? mondayOf(today);
  const end = to ?? today;
  const [first, last] = start <= end ? [start, end] : [end, start];
  return { period, from: first, to: daysBetween(first, last) >= LONGEST ? addDays(first, LONGEST - 1) : last };
}

export function describeRange({ from, to }: Range) {
  return from === to ? formatDay(from) : formatRange(from, to);
}

export const daysIn = ({ from, to }: Range) => Array.from({ length: daysBetween(from, to) + 1 }, (_, index) => addDays(from, index));

/**
 * The range of the same length just before. While a range is still running, only
 * as many of its days are compared as have begun, so Tuesday is not compared with a whole week.
 */
export function previousRange({ from, to }: Range, today: string): Range & { upTo: string } {
  const length = daysBetween(from, to) + 1;
  const upTo = today < from || today > to ? to : today;
  return { from: addDays(from, -length), to: addDays(upTo, -length), upTo };
}

/** The Mondays of the weeks that lie completely in the range and are over. */
export function wholeWeeks({ from, to }: Range, today: string) {
  const weeks: string[] = [];
  for (let monday = from === mondayOf(from) ? from : addDays(mondayOf(from), 7); addDays(monday, 6) <= to && addDays(monday, 6) < today; monday = addDays(monday, 7)) {
    weeks.push(monday);
  }
  return weeks;
}

/** The first days of the months that lie completely in the range and are over. */
export function wholeMonths({ from, to }: Range, today: string) {
  const months: string[] = [];
  for (let first = from === firstOfMonth(from) ? from : addDays(lastOfMonth(from), 1); lastOfMonth(first) <= to && lastOfMonth(first) < today; first = addDays(lastOfMonth(first), 1)) {
    months.push(first);
  }
  return months;
}

// Totals -------------------------------------------------------------------------

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
const average = (values: number[]) => (values.length === 0 ? null : sum(values) / values.length);

function totalByDay(days: DayMinutes[]) {
  const totals = new Map<string, number>();
  for (const { day, minutes } of days) if (minutes > 0) totals.set(day, (totals.get(day) ?? 0) + minutes);
  return totals;
}

const within = ({ from, to }: Range) => ({ day }: { day: string }) => day >= from && day <= to;

/** Minutes after the midnight that began `day`, so 2:00 am the next day is 1,560. */
const minutesFrom = (day: string, local: string) =>
  daysBetween(day, local.slice(0, 10)) * 1440 + Number(local.slice(11, 13)) * 60 + Number(local.slice(14, 16));

export type Targets = { daily: number | null; weekly: number | null };

/** Every figure on My time, for one range. `time` must also cover the range before it. */
export function summarise(time: MyTime, range: Range, today: string, targets: Targets = { daily: null, weekly: null }) {
  const days = (kind: MyEntry["kind"]) => time.entries.filter((entry) => entry.kind === kind).flatMap((entry) => entry.days);
  const work = days("work");
  const byDay = totalByDay(work.filter(within(range)));
  const worked = sum([...byDay.values()]);
  const ranked = [...byDay].map(([day, minutes]) => ({ day, minutes })).toSorted((a, b) => b.minutes - a.minutes || a.day.localeCompare(b.day));

  // A day still being worked is not a short day yet.
  const running = time.entries.some(({ end }) => end === null);
  const finished = ranked.filter(({ day }) => !running || day !== today);

  const weeks = wholeWeeks(range, today);
  const inWeeks = weeks.map((monday) => sum(work.filter(within({ from: monday, to: addDays(monday, 6) })).map(({ minutes }) => minutes)));

  // A shift belongs to the day it began, so one that ends at 2 am finishes late and not early.
  const starts = new Map<string, number>();
  const ends = new Map<string, number | null>();
  for (const { start, end } of time.shifts) {
    const day = start.slice(0, 10);
    if (!within(range)({ day })) continue;
    starts.set(day, Math.min(starts.get(day) ?? Infinity, minutesFrom(day, start)));
    const known = ends.get(day);
    // A day still being worked has no finish yet.
    ends.set(day, end === null || known === null ? null : Math.max(known ?? 0, minutesFrom(day, end)));
  }

  const before = previousRange(range, today);
  const soFar = sum(work.filter(within({ from: range.from, to: before.upTo })).map(({ minutes }) => minutes));
  const previous = sum(work.filter(within(before)).map(({ minutes }) => minutes));
  return {
    worked,
    breaks: sum(days("break").filter(within(range)).map(({ minutes }) => minutes)),
    daysWorked: byDay.size,
    perDay: byDay.size === 0 ? null : worked / byDay.size,
    perWeek: average(inWeeks),
    weeks: weeks.length,
    start: average([...starts.values()]),
    finish: average([...ends.values()].filter((end) => end !== null)),
    longest: ranked[0] ?? null,
    // Of days that are equally short, the first.
    shortest: finished.find(({ minutes }) => minutes === finished.at(-1)?.minutes) ?? null,
    before: { from: before.from, to: before.to, worked: previous, change: soFar - previous },
    overDaily: targets.daily === null || byDay.size === 0 ? null : worked - targets.daily * byDay.size,
    overWeekly: targets.weekly === null || weeks.length === 0 ? null : sum(inWeeks) - targets.weekly * weeks.length,
  };
}

export type Summary = ReturnType<typeof summarise>;

// Charts and tables --------------------------------------------------------------

/** One colour each for the first seven, and one for all the others. */
export const COLOURS = 7;

export type Series = { key: string; name: string; /** From 1, or 0 for everything that has no colour of its own. */ colour: number };

/** Gives each thing its colour by its place in the whole list, so a colour never changes with the range. */
export const toSeries = (things: { key: string; name: string }[]): Series[] =>
  things.map((thing, index) => ({ ...thing, colour: index < COLOURS ? index + 1 : 0 }));

export type Slice = DayMinutes & { key: string };

export const mySlices = (time: MyTime): Slice[] =>
  time.entries.filter(({ kind }) => kind === "work").flatMap((entry) => entry.days.map((day) => ({ ...day, key: targetKey(entry) })));

/** Total and share for each thing in the range, most first. */
export function breakdown(slices: Slice[], series: Series[], range: Range) {
  const shown = slices.filter(within(range));
  const total = sum(shown.map(({ minutes }) => minutes));
  return series
    .map((item) => ({ ...item, minutes: sum(shown.filter(({ key }) => key === item.key).map(({ minutes }) => minutes)) }))
    .filter(({ minutes }) => minutes > 0)
    .toSorted((a, b) => b.minutes - a.minutes || a.name.localeCompare(b.name))
    .map((item) => ({ ...item, share: Math.round((item.minutes / total) * 100) }));
}

export const units = { day: "By day", week: "By week", month: "By month" } as const;
export type Unit = keyof typeof units;

/** One row for each person, with a total for each day, week or month and the average. */
export function teamGrid(data: ProjectTime, range: Range, unit: Unit, today: string) {
  const start = { day: (day: string) => day, week: mondayOf, month: firstOfMonth }[unit];
  const columns = [...new Set(daysIn(range).map(start))];
  const whole = { day: null, week: wholeWeeks(range, today), month: wholeMonths(range, today) }[unit];
  const days = data.days.filter(within(range));
  return {
    columns,
    label: (column: string) => ({ day: formatDay(column).split(" ").slice(0, 2).join(" "), week: formatWeek(column), month: formatMonth(column) })[unit],
    rows: data.people
      .map(({ id, name }) => {
        const own = days.filter(({ person }) => person === id);
        const totals = new Map<string, number>();
        for (const { day, minutes } of own) totals.set(start(day), (totals.get(start(day)) ?? 0) + minutes);
        const cells = columns.map((column) => totals.get(column) ?? 0);
        const counted = whole ? whole.map((column) => totals.get(column) ?? 0) : cells.filter((minutes) => minutes > 0);
        return { id, name, cells, total: sum(cells), average: average(counted) };
      })
      .filter(({ total }) => total > 0)
      .toSorted((a, b) => a.name.localeCompare(b.name)),
  };
}
