import type { StatusTone } from "@/components/status";
import { formatWeek } from "@/lib/dates";
import { byName } from "@/lib/employee-sort";
import { shownName } from "@/lib/person-name";
import type { Table } from "@/lib/report-tables";

export const MAX_REPORT_TEXT = 5000;

/** The three boxes of a report, in order. Keys are the column names. */
export const reportBoxes = {
  done: { label: "What I did", required: true },
  next_steps: { label: "What's next", required: false },
  blockers: { label: "Blockers", required: false },
} as const;
export type ReportText = Record<keyof typeof reportBoxes, string>;

/** What became of a week. The SQL function report_weeks decides which. */
export const weekStatuses = {
  submitted: { label: "Submitted", tone: "good" },
  late: { label: "Late", tone: "danger" },
  missing: { label: "Missing", tone: "danger" },
  draft: { label: "Draft", tone: "neutral" },
  reopened: { label: "Reopened", tone: "warn" },
  due: { label: "Not written yet", tone: "neutral" },
  // The week someone joined or left, or reports were turned on.
  optional: { label: "Optional", tone: "neutral" },
} as const satisfies Record<string, { label: string; tone: StatusTone }>;
export type WeekStatus = keyof typeof weekStatuses;

export type ReportWeek = {
  week_start: string;
  due_on: string;
  status: WeekStatus;
  report_id: string | null;
  late: boolean | null;
  /** The project it was or will be written for. */
  project_name?: string;
};

/** A week the employee can still write or change. */
export const isWritable = (status: WeekStatus) => status !== "submitted" && status !== "late";

export type GridProject = {
  id: string;
  name: string;
  /** Whether reports are being asked for now. */
  weekly_reports: boolean;
  weeks: string[];
  employees: {
    id: string;
    full_name: string;
    employee_id: string | null;
    archived: boolean;
    moved?: boolean;
    /** By the Monday of each week. `report_id` is set only when an admin may open it. */
    weeks: Record<string, { status: WeekStatus; report_id: string | null }>;
  }[];
};
export type ReportGrid = { from: string | null; to: string | null; projects: GridProject[] };

/** The grid as plain rows for downloads. The Project column appears only for more than one. */
export function weeklyReportsTable({ projects }: ReportGrid, withProject: boolean): Table {
  const weeks = [...new Set(projects.flatMap((project) => project.weeks))].sort();
  return {
    columns: ["Employee", "Employee ID", ...(withProject ? ["Project"] : []), ...weeks.map(formatWeek)],
    rows: projects.flatMap((project) =>
      project.employees.toSorted(byName).map((employee) => [
        shownName(employee),
        employee.employee_id,
        ...(withProject ? [project.name] : []),
        ...weeks.map((week) => {
          const status = employee.weeks[week]?.status;
          return status ? weekStatuses[status].label : null;
        }),
      ]),
    ),
  };
}
