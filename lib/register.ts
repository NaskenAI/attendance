import { formatTime, formatWeekday } from "@/lib/dates";

export type Mark = "attended" | "missed" | "not_expected";

export type RegisterMeeting = { day: string; start_time: string; cancelled: boolean };

export type RegisterPerson = {
  id: string;
  full_name: string;
  employee_id: string | null;
  archived: boolean;
  moved?: boolean;
  /** One for each meeting, in the same order. */
  marks: Mark[];
  attended: number;
  expected: number;
  percent: number | null;
  /** Below the project's threshold. */
  low: boolean;
};

/** The latest meetings, oldest first, and everyone's marks. The SQL function meeting_register returns this. */
export type Register = { threshold: number; meetings: RegisterMeeting[]; people: RegisterPerson[] };

const words: Record<Mark, string> = { attended: "attended", missed: "missed", not_expected: "not expected" };

/** What a mark means, such as "Wed 9 Dec, 7:30 pm: attended". */
export function describeMark({ day, start_time, cancelled }: RegisterMeeting, mark: Mark) {
  return `${formatWeekday(day)}, ${formatTime(start_time)}: ${cancelled ? "cancelled, not expected" : words[mark]}`;
}

/** The month above each meeting, only where it changes. */
export function monthLabels(meetings: RegisterMeeting[]) {
  return meetings.map(({ day }, index) => {
    const month = day.slice(0, 7);
    return index > 0 && meetings[index - 1].day.startsWith(month) ? null : formatWeekday(day).split(" ")[2];
  });
}
