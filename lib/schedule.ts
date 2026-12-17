import { formatTime, zoneName } from "@/lib/dates";

/** Weekdays by number, Monday first, as the database stores them. */
export const weekdayNames = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;

export const fullWeekdayNames = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;

/** Describes a schedule, such as "Mon–Fri, 9:30 am Kolkata time". */
export function describeSchedule(weekdays: number[], startTime: string | null, timeZone: string) {
  if (weekdays.length === 0 || !startTime) return "No regular meetings";
  const days = weekdays.toSorted((a, b) => a - b);
  const name = (day: number) => weekdayNames[day - 1];
  const inARow = days.length > 2 && days[days.length - 1] - days[0] === days.length - 1;
  const text = inARow ? `${name(days[0])}–${name(days[days.length - 1])}` : days.map(name).join("/");
  return `${text}, ${formatTime(startTime)} ${zoneName(timeZone)}`;
}
