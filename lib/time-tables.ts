import { formatDay } from "@/lib/dates";
import type { Table } from "@/lib/report-tables";
import {
  breakdown, describeRange, formatClock, mySlices, targetKey, teamGrid, timeOf, toHours, toSeries, units, wholeWeeks,
  type MyTime, type ProjectEntry, type ProjectTime, type Range, type Summary, type Unit,
} from "@/lib/time";

// Time as rows for the downloads. Hours are numbers, such as 7.5, so that a spreadsheet can add them up.

const marks = ({ manual, edited }: { manual: boolean; edited: boolean }) => [manual && "Added by hand", edited && "Edited"].filter(Boolean).join(", ");
const asMoment = (local: string | null) => (local ? `${local.slice(0, 10)} ${local.slice(11)}` : null);

export function myEntriesTable(time: MyTime, range: Range): Table {
  const names = new Map(time.things.map((thing) => [targetKey(thing), thing.name]));
  return {
    columns: ["Day", "Start", "End", "Hours", "Kind", "Project or label", "Note", "Marked"],
    // One row for each day, so that a night shift adds up on both.
    rows: time.entries.flatMap((entry) =>
      entry.days
        .filter(({ day }) => day >= range.from && day <= range.to)
        .map(({ day, minutes }) => [
          day, asMoment(entry.start), asMoment(entry.end), toHours(minutes), entry.kind === "break" ? "Break" : "Work",
          entry.kind === "break" ? null : (names.get(targetKey(entry)) ?? null), entry.note, marks(entry) || null,
        ]),
    ),
  };
}

const hours = (minutes: number | null) => (minutes === null ? null : toHours(minutes));
const onDay = (day: Summary["shortest"]) => (day ? `${day.day} (${toHours(day.minutes)} h)` : null);

export function mySummaryTable(time: MyTime, range: Range, summary: Summary): Table {
  return {
    columns: ["Figure", "Value"],
    rows: [
      ["Range", describeRange(range)],
      ["Timezone", time.timezone],
      ["Hours worked", toHours(summary.worked)],
      ["Hours on breaks", toHours(summary.breaks)],
      ["Days worked", summary.daysWorked],
      ["Average hours per day worked", hours(summary.perDay)],
      ["Average hours per whole week", hours(summary.perWeek)],
      ["Average start", summary.start === null ? null : formatClock(summary.start)],
      ["Average finish", summary.finish === null ? null : formatClock(summary.finish)],
      ["Longest day", onDay(summary.longest)],
      ["Shortest day", onDay(summary.shortest)],
      [`Hours in ${describeRange(summary.before)}`, toHours(summary.before.worked)],
      ["Change in hours", toHours(summary.before.change)],
      ["Hours over the daily target", hours(summary.overDaily)],
      ["Hours over the weekly target", hours(summary.overWeekly)],
      ...breakdown(mySlices(time), toSeries(time.things.map((thing) => ({ key: targetKey(thing), name: thing.name }))), range).map(
        ({ name, minutes, share }) => [`${name} (${share}%)`, toHours(minutes)],
      ),
    ],
  };
}

const averages: Record<Unit, string> = { day: "Average per day worked", week: "Average per whole week", month: "Average per whole month" };

export function teamTable(data: ProjectTime, range: Range, unit: Unit, today: string): Table {
  const grid = teamGrid(data, range, unit, today);
  return {
    columns: ["Person", "Total", averages[unit], ...grid.columns.map((column) => (unit === "month" ? column.slice(0, 7) : column))],
    rows: grid.rows.map(({ name, total, average, cells }) => [name, toHours(total), hours(average), ...cells.map(toHours)]),
  };
}

export const averageLabel = (unit: Unit, range: Range, today: string) =>
  unit === "week" && wholeWeeks(range, today).length === 0 ? `${averages.week} (none yet)` : averages[unit];

export function teamEntriesTable(entries: ProjectEntry[]): Table {
  return {
    columns: ["Person", "Project", "Start", "End", "Timezone", "Hours", "Note", "Marked"],
    rows: entries.map((entry) => [
      entry.person, entry.project, asMoment(entry.start), asMoment(entry.end), entry.timezone, toHours(entry.minutes), entry.note, marks(entry) || null,
    ]),
  };
}

export const parseUnit = (value: unknown): Unit => (typeof value === "string" && Object.hasOwn(units, value) ? (value as Unit) : "day");

/** The day and time of an entry, for names that screen readers say. */
export const entryName = ({ start }: { start: string }) => `${formatDay(start.slice(0, 10))}, ${timeOf(start)}`;
