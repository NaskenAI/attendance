import { formatDay, formatMonth, formatTime, formatWeek, meetingName, zoneName } from "@/lib/dates";
import { byName } from "@/lib/employee-sort";
import { shownName } from "@/lib/person-name";
import type { AttendanceReport, MeetingInfo, MyAttendance, ReportEmployee, ReportGroup } from "@/lib/report";

export type Cell = string | number | null;

/** A report as plain rows. Pages, CSV files and Excel files all show these. */
export type Table = {
  columns: string[];
  rows: Cell[][];
  /** Totals under the rows. */
  footer?: Cell[][];
  /** Ids matching `rows`, for links to each employee or meeting. */
  ids?: string[];
  /** When each row's meeting, week or month was, in a form that sorts. The page uses it, downloads do not. */
  when?: string[];
};

/**
 * Names the timezone once, in the heading, when every meeting shares it.
 * Otherwise each time carries its own.
 */
const timeColumn = (project: AttendanceReport["project"]) => (project ? `Time (${zoneName(project.timezone)})` : "Time");
const timeCell = (project: AttendanceReport["project"], { start_time, timezone }: MeetingInfo) =>
  project ? formatTime(start_time) : `${formatTime(start_time)} ${zoneName(timezone)}`;

/** Adds a Project column only when a report covers more than one. */
const projectColumn = (report: Pick<AttendanceReport, "project">) => (report.project ? [] : ["Project"]);
const projectCell = (report: Pick<AttendanceReport, "project">, name: string | null) => (report.project ? [] : [name]);

const employeeColumns = (report: AttendanceReport) => ["Employee", "Employee ID", ...projectColumn(report)];
const employeeCells = (report: AttendanceReport, employee: ReportEmployee) => [
  shownName(employee),
  employee.employee_id,
  ...projectCell(report, employee.project_name),
];

/** Lowest attendance first. People with no meetings go last. */
export function byAttendance(a: ReportEmployee, b: ReportEmployee) {
  return (a.percent ?? Infinity) - (b.percent ?? Infinity) || byName(a, b);
}

export function employeesTable(report: AttendanceReport): Table {
  const employees = report.employees.toSorted(byAttendance);
  return {
    columns: [...employeeColumns(report), "Attendance %", "Below threshold", "Expected", "Attended", "Missed"],
    rows: employees.map((employee) => [
      ...employeeCells(report, employee),
      employee.percent,
      employee.low ? "Low" : null,
      employee.expected,
      employee.attended,
      employee.missed,
    ]),
    ids: employees.map(({ id }) => id),
  };
}

const when = (meeting: MeetingInfo) => `${meeting.meeting_date} ${meeting.start_time}`;

/** Meetings held, with cancelled and unrecorded dates in their place. */
export function meetingsTable(report: AttendanceReport, withNotes = true): Table {
  const { figures } = report;
  const held = report.meetings.map((meeting) => ({ ...meeting, status: "Held" }));
  const gaps = report.gaps.map((gap) => ({
    ...gap,
    id: "",
    name: meetingName(gap.meeting_date, gap.start_time),
    status: gap.status === "cancelled" ? `Cancelled: ${gap.cancel_reason}` : "Not recorded",
    attended: null,
    expected: null,
    percent: null,
    notes: null,
  }));
  const rows = [...held, ...gaps].sort((a, b) => (when(a) < when(b) ? -1 : when(a) > when(b) ? 1 : 0));
  const blanks = [null, null, ...projectCell(report, null), null];
  return {
    columns: [
      "Meeting",
      "Date",
      timeColumn(report.project),
      ...projectColumn(report),
      "Status",
      "Attended",
      "Expected",
      "Attendance %",
      ...(withNotes ? ["Discussion notes"] : []),
    ],
    rows: rows.map((meeting) => [
      meeting.name,
      formatDay(meeting.meeting_date),
      timeCell(report.project, meeting),
      ...projectCell(report, meeting.project_name),
      meeting.status,
      meeting.attended,
      meeting.expected,
      meeting.percent,
      ...(withNotes ? [meeting.notes] : []),
    ]),
    footer: [
      ["Total", ...blanks, figures.attended, figures.expected, figures.percent],
      ["Average per meeting", ...blanks, figures.average_attended, null, null],
    ],
    ids: rows.map(({ id }) => id),
    when: rows.map(when),
  };
}

function groupTable(name: string, groups: ReportGroup[], title: (group: ReportGroup) => string): Table {
  return {
    columns: [
      name,
      "Scheduled",
      "Held",
      "Cancelled",
      "Not recorded",
      "Total attendances",
      "Average per meeting",
      "Attendance %",
    ],
    rows: groups.map((group) => [
      title(group),
      group.scheduled,
      group.held,
      group.cancelled,
      group.not_recorded,
      group.attended,
      group.average_attended,
      group.percent,
    ]),
    when: groups.map(({ key }) => key),
  };
}

export const weeklyTable = (report: AttendanceReport) => groupTable("Week", report.weeks, ({ key }) => formatWeek(key));
export const monthlyTable = (report: AttendanceReport) =>
  groupTable("Month", report.months, ({ key }) => formatMonth(key));
export const projectsTable = (report: AttendanceReport) =>
  groupTable("Project", report.projects, (group) => group.project_name ?? "");

/** The meeting's name, with its date unless the name already is the date, and the timezone. */
function meetingHeading(meeting: MeetingInfo) {
  const usual = meetingName(meeting.meeting_date, meeting.start_time);
  const when = `${usual} ${zoneName(meeting.timezone)}`;
  return meeting.name === usual ? when : `${meeting.name} (${when})`;
}

export function registerTable(report: AttendanceReport): Table {
  const employees = report.employees.toSorted(byName);
  return {
    columns: [
      ...employeeColumns(report),
      ...report.meetings.map((meeting) => [meetingHeading(meeting), ...projectCell(report, meeting.project_name)].join(", ")),
    ],
    rows: employees.map((employee) => {
      const marks: Cell[] = report.meetings.map(() => null);
      for (const position of employee.attended_at) marks[position - 1] = "Attended";
      for (const position of employee.missed_at) marks[position - 1] = "Missed";
      return [...employeeCells(report, employee), ...marks];
    }),
    footer: [["Attended", null, ...projectCell(report, null), ...report.meetings.map(({ attended }) => attended)]],
    ids: employees.map(({ id }) => id),
  };
}

/** One employee's own meetings, newest first. */
export function historyTable(report: Pick<MyAttendance, "project" | "employees" | "meetings">): Table {
  const [employee] = report.employees;
  const attended = new Set(employee.attended_at);
  const positions = [...employee.attended_at, ...employee.missed_at].sort((a, b) => b - a);
  const meetings = positions.flatMap((position) => {
    const meeting = report.meetings[position - 1];
    return meeting ? [{ meeting, position }] : [];
  });
  return {
    columns: ["Meeting", "Date", timeColumn(report.project), ...projectColumn(report), "Attendance"],
    rows: meetings.map(({ meeting, position }) => [
      meeting.name,
      formatDay(meeting.meeting_date),
      timeCell(report.project, meeting),
      ...projectCell(report, meeting.project_name),
      attended.has(position) ? "Attended" : "Missed",
    ]),
    ids: meetings.map(({ meeting }) => meeting.id),
    when: meetings.map(({ meeting }) => when(meeting)),
  };
}

/** For the page: a meeting without a name of its own is named by its date and time, so one column says it all. */
export function withoutRepeats(table: Table): Table {
  const [name, date, time] = table.columns;
  if (name !== "Meeting" || date !== "Date" || !time.startsWith("Time")) return table;
  const whole = (row: Cell[]) => `${row[1]}, ${row[2]}`;
  if (!table.rows.every((row) => whole(row).startsWith(String(row[0])))) return table;
  const merge = (rows: Cell[][] | undefined) => rows?.map((row) => [row[0], ...row.slice(3)]);
  return {
    ...table,
    columns: [time.replace("Time", "Meeting"), ...table.columns.slice(3)],
    rows: table.rows.map((row) => [whole(row), ...row.slice(3)]),
    footer: merge(table.footer),
  };
}

/** Every downloadable report. The keys appear in addresses and file names. */
export const reportTables = {
  meetings: meetingsTable,
  weekly: weeklyTable,
  monthly: monthlyTable,
  projects: projectsTable,
  employees: employeesTable,
  register: registerTable,
  history: historyTable,
};

export type ReportKind = keyof typeof reportTables;

export function describePeriod(
  period: string,
  { project, from, to }: Pick<AttendanceReport, "from" | "to"> & { project: object | null },
) {
  if (period === "project-start" && !project) return "Since each project started";
  if (from && to) return from === to ? formatDay(from) : `${formatDay(from)} to ${formatDay(to)}`;
  if (from) return `From ${formatDay(from)}`;
  if (to) return `Up to ${formatDay(to)}`;
  return "All meetings";
}
