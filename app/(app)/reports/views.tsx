import { CalendarCheck, FileText } from "lucide-react";
import { AttendanceBars } from "@/components/attendance-bars";
import { EmptyState } from "@/components/empty-state";
import { ExportLinks } from "@/components/export-links";
import { RegisterReport, ReportTable } from "@/components/report-table";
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
export const TIME = "time";

const hints: Partial<Record<TableView, string>> = {
  employees: "Lowest attendance first. Only meetings that were held count, from the day each person was added.",
  weekly: "Weeks run from Monday to Sunday. “Scheduled” covers dates up to today.",
  monthly: "“Scheduled” covers dates up to today.",
  register: "Filled: attended. Red outline: missed. Blank: not expected.",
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
    ...(!oneProject && { [WEEKLY_REPORTS]: "Weekly reports", [TIME]: "Time" }),
  }).filter(([key]) => !(oneProject && key === "projects"));
  return (
    <Tabs
      label="Report views"
      look="switch"
      tabs={views.map(([key, label]) => ({
        // Time has its own page, because its ranges are others.
        href: key === TIME ? withParams(`${path}/time`, choice) : withParams(path, { ...choice, view: key }),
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
      <h2 className="text-base font-medium">
        {describePeriod(choice.period, { project: project ? { ...project, threshold: 0 } : null, from, to }).replace(
          "All meetings",
          "All weeks",
        )}
      </h2>
      {projects.length === 0 ? (
        <EmptyState icon={FileText} text="No weekly reports in this period" />
      ) : (
        <>
          <p className="text-xs text-muted-foreground">
            Open a report by choosing its status. Only its author can read a draft. The week someone joins or leaves is
            optional.
          </p>
          {projects.map((item) => (
            <section key={item.id} className="space-y-2">
              {!project && <h3 className="font-medium break-words">{item.name}</h3>}
              {!item.weekly_reports && <p className="text-xs text-muted-foreground">Weekly reports are off for this project.</p>}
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
  const caption = view === "summary" ? "" : `${tables[view]} for ${about}`;
  const link = { meetings: "/meetings", employees: "/reports/employees", register: "/reports/employees" };

  return (
    <>
      <h2 className="text-base font-medium">{describePeriod(params.period, report)}</h2>
      {held === 0 && scheduled === 0 ? (
        <EmptyState icon={CalendarCheck} text="No meetings in this period" />
      ) : view === "summary" ? (
        <Summary report={report} />
      ) : (
        <section className="space-y-2">
          {hints[view] && <p className="text-xs text-muted-foreground">{hints[view]}</p>}
          {view === "register" ? (
            <RegisterReport caption={caption} table={reportTables.register(report)} link={link.register} />
          ) : (
            <ReportTable
              caption={caption}
              table={view === "meetings" ? reportTables.meetings(report, false) : reportTables[view](report)}
              link={view in link ? link[view as keyof typeof link] : undefined}
            />
          )}
          <ExportLinks name={`${tables[view].toLowerCase()} report`} report={view} params={params} />
        </section>
      )}
    </>
  );
}

const count = (value: number, word: string) => `${value} ${word}${value === 1 ? "" : "s"}`;

export function Summary({ report }: { report: AttendanceReport }) {
  const { figures, project } = report;
  const main = [
    { label: "Attendance", value: figures.percent === null ? "None" : `${figures.percent}%` },
    { label: "Average attended per meeting", value: figures.average_attended ?? "None" },
    { label: project ? `People below ${project.threshold}%` : "People below their project's threshold", value: figures.low },
  ];
  const employees = report.employees.filter(({ expected }) => expected > 0).toSorted(byAttendance);
  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <dl className="divide-y divide-row-line rounded-lg border bg-card sm:grid sm:grid-cols-3 sm:divide-x sm:divide-y-0">
          {main.map(({ label, value }) => (
            <div key={label} className="flex items-baseline justify-between gap-4 px-4 py-3 sm:block">
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd className="text-xl font-medium">{value}</dd>
            </div>
          ))}
        </dl>
        <p className="max-w-[75ch] text-muted-foreground">
          {count(figures.held, "meeting")} held. Of {count(figures.scheduled, "scheduled date")} up to today,{" "}
          {figures.cancelled} {figures.cancelled === 1 ? "was" : "were"} cancelled and {figures.not_recorded}{" "}
          {figures.not_recorded === 1 ? "was" : "were"} not recorded. Those never count as missed.
        </p>
      </div>
      {employees.length > 0 && <AttendanceBars employees={employees} showProject={!project} link />}
      {figures.held > 0 && <WeeklyChart weeks={report.weeks} threshold={project?.threshold} />}
    </div>
  );
}
