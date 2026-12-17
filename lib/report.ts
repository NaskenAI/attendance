// The shapes returned by the SQL functions meeting_checklist and attendance_report.

export type MeetingInfo = {
  id: string;
  project_name: string;
  timezone: string;
  meeting_date: string;
  start_time: string;
  name: string;
};

/** A meeting due today, on the home page. */
export type TodayMeeting = {
  project_id: string;
  project_name: string;
  timezone: string;
  day: string;
  start_time: string;
  meeting_id: string | null;
  status: "not_started" | "in_progress" | "done" | "cancelled";
  cancel_reason: string | null;
  attended: number;
};

/** A row in a project's list. Only dates that were not recorded have no id. */
export type ListedMeeting = Omit<MeetingInfo, "id" | "project_name" | "timezone"> & {
  cancel_reason: string | null;
  attended: number;
  notes_preview: string | null;
} & ({ id: string; status: "held" | "cancelled" } | { id: null; status: "not_recorded" });

export type ChecklistEmployee = { id: string; full_name: string; employee_id: string | null; attended: boolean };

export type Checklist = Omit<MeetingInfo, "timezone"> & {
  project_id: string;
  status: "held" | "cancelled";
  cancel_reason: string | null;
  finished: boolean;
  notes: string;
  notes_version: number;
  employees: ChecklistEmployee[];
};

type Tally = { expected: number; attended: number; percent: number | null };

export type ReportMeeting = MeetingInfo & Tally & { notes: string | null };

/** A scheduled date with no held meeting. Never counted as missed. */
export type ReportGap = Omit<MeetingInfo, "id" | "name"> & {
  status: "cancelled" | "not_recorded";
  cancel_reason: string | null;
};

type Totals = Tally & {
  /** Scheduled dates up to today: held, cancelled or not recorded. */
  scheduled: number;
  /** Every meeting held, unscheduled ones included. */
  held: number;
  cancelled: number;
  not_recorded: number;
  average_attended: number | null;
};

/** Totals for a week (the key is its Monday), a month (its first day) or a project (its id). */
export type ReportGroup = Totals & { key: string; project_name: string | null };

export type ReportEmployee = Tally & {
  id: string;
  full_name: string;
  employee_id: string | null;
  project_name: string;
  archived: boolean;
  missed: number;
  /** Below their project's threshold. */
  low: boolean;
  threshold: number;
  /** Positions in `meetings`, counted from 1. Meetings in neither list do not count for them. */
  attended_at: number[];
  missed_at: number[];
};

/** What an employee gets. Meetings they were not expected at are null. */
export type MyAttendance = Pick<AttendanceReport, "project" | "from" | "to" | "employees" | "weeks"> & {
  meetings: (ReportMeeting | null)[];
};

export type AttendanceReport = {
  /** Null when the report covers all projects. */
  project: { id: string; name: string; timezone: string; threshold: number } | null;
  from: string | null;
  to: string | null;
  figures: Totals & { low: number };
  meetings: ReportMeeting[];
  gaps: ReportGap[];
  weeks: ReportGroup[];
  months: ReportGroup[];
  projects: ReportGroup[];
  employees: ReportEmployee[];
};
