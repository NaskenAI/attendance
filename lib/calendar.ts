import { z } from "zod";
import { addDays, formatDay, formatMonth, formatRange } from "@/lib/dates";
import { daysIn, mondayOf, type Range } from "@/lib/time";
import type { Item } from "@/lib/timeline";

/** The views of one person's calendar. "Team day" is beside them: everyone's day in lanes, on the same page. */
export const calendarViews = { month: "Month", week: "Week", day: "Day" } as const;
export type CalendarView = keyof typeof calendarViews;
export const TEAM_DAY = "team";
export type CalendarChoice = { view: CalendarView; date: string };

/** Reads the page's address. Whatever is not valid falls back to this month. */
export const parseCalendar = (params: Record<string, string | string[] | undefined>, today: string): CalendarChoice =>
  z.object({ view: z.enum(["month", "week", "day"]).catch("month"), date: z.iso.date().catch(today) }).parse(params);

const firstOf = (date: string) => `${date.slice(0, 7)}-01`;
export function moveMonth(date: string, months: number) {
  const moved = new Date(`${firstOf(date)}T00:00:00Z`);
  moved.setUTCMonth(moved.getUTCMonth() + months);
  return moved.toISOString().slice(0, 10);
}

/** The days a view shows. A month has whole weeks, so it starts and ends with days of the months beside it. */
export function calendarRange({ view, date }: CalendarChoice): Range {
  if (view === "day") return { from: date, to: date };
  if (view === "week") return { from: mondayOf(date), to: addDays(mondayOf(date), 6) };
  return { from: mondayOf(firstOf(date)), to: addDays(mondayOf(addDays(moveMonth(date, 1), -1)), 6) };
}

export const stepCalendar = ({ view, date }: CalendarChoice, by: 1 | -1) =>
  view === "month" ? moveMonth(date, by) : addDays(date, view === "week" ? 7 * by : by);

export function describeCalendar(choice: CalendarChoice) {
  if (choice.view === "month") return formatMonth(choice.date);
  const { from, to } = calendarRange(choice);
  return from === to ? formatDay(from) : formatRange(from, to);
}

export const monthDays = (date: string) => daysIn(calendarRange({ view: "month", date }));

/** Events, the meetings of someone's projects, and the due dates of their own to-dos. */
export const onCalendar = (items: Item[]) => items.filter(({ kind, own }) => kind === "event" || kind === "meeting" || (kind === "to_do" && own));

/** What the form starts with for a new event: the next whole hour, or 9 am on another day. */
export function newEventTimes(date: string, now: string) {
  const hour = date === now.slice(0, 10) ? Math.min(Number(now.slice(11, 13)) + 1, 22) : 9;
  const at = (value: number) => `${String(value).padStart(2, "0")}:00`;
  return { starts_on: date, start_time: at(hour), ends_on: date, end_time: at(hour + 1) };
}

/** A location that can be opened. Only web addresses, so that nothing else can hide in a link. */
export const linkIn = (location: string | null) => (location && /^https?:\/\/\S+$/i.test(location) && URL.canParse(location) ? location : null);
