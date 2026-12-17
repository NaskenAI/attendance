import { AttendanceBars } from "@/components/attendance-bars";
import { ExportLinks } from "@/components/export-links";
import { ReportTable } from "@/components/report-table";
import { Tabs } from "@/components/tabs";
import { WeeklyChart } from "@/components/weekly-chart";
import { withParams } from "@/lib/addresses";
import type { PeriodChoice } from "@/lib/periods";
import type { ProjectDetails } from "@/lib/projects";
import type { AttendanceReport } from "@/lib/report";
import { getReport } from "@/lib/report-data";
import { byAttendance, describePeriod, reportTables, type ReportKind } from "@/lib/report-tables";
import { getReportGrid } from "@/lib/weekly-report-data";
import { ReportGridTable } from "./report-grid";

// What /reports shows for every project, and each project's own tabs show for one.

const tables = {
  employees: "Employees",
  meetings: "Meetings",
  weekly: "Weekly",
  monthly: "Monthly",
  projects: "Projects",
  register: "Register",
} as const satisfies Partial<Record<ReportKind, string>>;
type TableView = keyof typeof tables;
export type ReportView = TableView | "summary";
export const WEEKLY_REPORTS = "weekly-reports";

const hints: Partial<Record<TableView, string>> = {
  employees: "Lowest attendance first. Only meetings that were held count, from the day each person was added.",
  weekly: "Weeks run from Monday to Sunday. “Scheduled” covers dates up to today.",
  monthly: "“Scheduled” covers dates up to today.",
  register: "✓ is attended, ✕ is missed. Blank means the person was not expected.",
};

/** The view named in the address, or the summary. One project has no "Projects" view. */
export function parseView(view: unknown, oneProject: boolean): ReportView {
  const isTable = typeof view === "string" && Object.hasOwn(tables, view) && !(oneProject && view === "projects");
  return isTable ? (view as TableView) : "summary";
}

type TabsProps = { path: string; current: string; choice: PeriodChoice; oneProject?: boolean };

export function ViewTabs({ path, current, choice, oneProject }: TabsProps) {
  const views = Object.entries({
    summary: "Summary",
    ...tables,
    // In a project these have their own tab.
    ...(!oneProject && { [WEEKLY_REPORTS]: "Weekly reports" }),
  }).filter(([key]) => !(oneProject && key === "projects"));
  return (
    <Tabs
      label="Report views"
      tabs={views.map(([key, label]) => ({
        href: withParams(path, { ...choice, view: key }),
        label,
        current: key === current,
      }))}
    />
  );
}

export async function WeeklyReports({ choice, project }: { choice: PeriodChoice; project?: ProjectDetails }) {
  const grid = await getReportGrid({ ...choice, projectId: project?.id });
  const { from, to, projects } = grid;
  return (
    <>
      <h2 className="text-lg font-semibold">
        {describePeriod(choice.period, { project: project ? { ...project, threshold: 0 } : null, from, to }).replace(
          "All meetings",
          "All weeks",
        )}
      </h2>
      {projects.length === 0 ? (
        <p className="text-muted">No weekly reports in this period.</p>
      ) : (
        <>
          <p className="text-sm text-muted">
            Open a report by choosing its status. Only its author can read a draft. The week someone joins or leaves is
            optional.
          </p>
          {projects.map((item) => (
            <section key={item.id} className="space-y-2">
              {!project && <h3 className="font-semibold break-words">{item.name}</h3>}
              {!item.weekly_reports && <p className="text-sm text-muted">Weekly reports are off for this project.</p>}
              <ReportGridTable project={item} />
            </section>
          ))}
          <ExportLinks
            name="weekly reports"
            report={WEEKLY_REPORTS}
            params={{ project: project?.id ?? "all", ...choice }}
          />
        </>
      )}
    </>
  );
}

type ReportProps = { choice: PeriodChoice; project?: ProjectDetails; view: ReportView };

export async function Report({ choice, project, view }: ReportProps) {
  const report = await getReport({ ...choice, projectId: project?.id });
  const params = { project: project?.id ?? "all", ...choice };
  const { held, scheduled } = report.figures;
  const about = report.project?.name ?? "all projects";
  const link = { meetings: "/meetings", employees: "/reports/employees", register: "/reports/employees" };

  return (
    <>
      <h2 className="text-lg font-semibold">{describePeriod(params.period, report)}</h2>
      {held === 0 && scheduled === 0 ? (
        <p className="text-muted">No meetings in this period.</p>
      ) : view === "summary" ? (
        <Summary report={report} />
      ) : (
        <section className="space-y-2">
          {hints[view] && <p className="text-sm text-muted">{hints[view]}</p>}
          <ReportTable
            caption={`${tables[view]} for ${about}`}
            table={view === "meetings" ? reportTables.meetings(report, false) : reportTables[view](report)}
            link={view in link ? (id) => `${link[view as keyof typeof link]}/${id}` : undefined}
            compact={view === "register"}
          />
          <ExportLinks name={`${tables[view].toLowerCase()} report`} report={view} params={params} />
        </section>
      )}
    </>
  );
}

const percent = (value: number | null) => (value === null ? "–" : `${value}%`);

export function Summary({ report }: { report: AttendanceReport }) {
  const { figures, project } = report;
  const tiles = [
    { label: "Attendance", value: percent(figures.percent) },
    { label: "Average attended per meeting", value: figures.average_attended ?? "–" },
    { label: project ? `Employees below ${project.threshold}%` : "Employees below threshold", value: figures.low },
    { label: "Meetings held", value: figures.held },
    { label: "Scheduled", value: figures.scheduled },
    { label: "Cancelled", value: figures.cancelled },
    { label: "Not recorded", value: figures.not_recorded },
  ];
  const employees = report.employees.filter(({ expected }) => expected > 0).toSorted(byAttendance);
  return (
    <>
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
        {tiles.map(({ label, value }) => (
          <div key={label} className="flex flex-col-reverse justify-end rounded-lg border border-line bg-surface p-3">
            <dt className="text-sm text-muted">{label}</dt>
            <dd className="text-2xl font-bold">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="text-sm text-muted">
        Attendance is attended ÷ expected, for meetings that were held. Cancelled and unrecorded dates never count as
        missed. “Scheduled” covers dates up to today, and “Meetings held” includes unscheduled ones.
      </p>
      {employees.length > 0 && <AttendanceBars employees={employees} showProject={!project} link />}
      {figures.held > 0 && <WeeklyChart weeks={report.weeks} threshold={project?.threshold} />}
    </>
  );
}
