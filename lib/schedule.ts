import { formatTime, zoneName } from "@/lib/dates";

/** Weekdays by number, Monday first, as the database stores them. */
export const weekdayNames = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;

export const fullWeekdayNames = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;

/** Describes a schedule, such as "Monday, Wednesday and Friday at 7:30 pm Kolkata time". */
export function describeSchedule(weekdays: number[], startTime: string | null, timeZone: string) {
  if (weekdays.length === 0 || !startTime) return "No regular meetings";
  const days = weekdays.toSorted((a, b) => a - b);
  const name = (day: number) => fullWeekdayNames[day - 1];
  const inARow = days.length > 2 && days[days.length - 1] - days[0] === days.length - 1;
  const text =
    days.length === 7
      ? "Every day"
      : inARow
        ? `${name(days[0])} to ${name(days[days.length - 1])}`
        : [days.slice(0, -1).map(name).join(", "), name(days[days.length - 1])].filter(Boolean).join(" and ");
  return `${text} at ${formatTime(startTime)} ${zoneName(timeZone)}`;
}

/** The same as a sentence, such as "Meets every day at 9:30 am Kolkata time." */
export function scheduleSentence(...schedule: Parameters<typeof describeSchedule>) {
  const text = describeSchedule(...schedule);
  return text.startsWith("No ") ? `${text}.` : `Meets ${text.replace("Every", "every")}.`;
}

/** Descriptions are typed by people, who often leave off the full stop. */
export const asSentence = (text: string) => (/[.!?]$/.test(text.trim()) ? text.trim() : `${text.trim()}.`);
