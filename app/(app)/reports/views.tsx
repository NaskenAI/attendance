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

/** What Attendance can be grouped by, each a table of its own. */
const groups = {
  employees: "Person",
  meetings: "Meeting",
  projects: "Project",
  register: "Day",
} as const satisfies Partial<Record<ReportKind, string>>;
type Group = keyof typeof groups;
export type ReportView = Group | "summary";
type Trend = "weekly" | "monthly";
const titles: Record<Group | Trend, string> = {
  employees: "Employees",
  meetings: "Meetings",
  projects: "Projects",
  register: "Register",
  weekly: "Weekly",
  monthly: "Monthly",
};
export const WEEKLY_REPORTS = "weekly-reports";
export const TIME = "time";
export const REVIEWS = "reviews";
export type ReportArea = "attendance" | typeof WEEKLY_REPORTS | typeof TIME | typeof REVIEWS;

const hints: Partial<Record<Group | Trend, string>> = {
  employees: "Lowest attendance first. Only meetings that were held count, from the day each person was added.",
  weekly: "Weeks run from Monday to Sunday. “Scheduled” covers dates up to today.",
  monthly: "“Scheduled” covers dates up to today.",
  register: "Filled: attended. Red outline: missed. Blank: not expected.",
};

/** Which part of Reports the address names. Attendance unless it names another. */
export function parseArea(view: unknown): ReportArea {
  return view === WEEKLY_REPORTS || view === REVIEWS ? view : "attendance";
}

/** The grouping named in the address, or the summary. One project has no "Project" grouping. */
export function parseView(view: unknown, oneProject: boolean): ReportView {
  const isGroup = typeof view === "string" && Object.hasOwn(groups, view) && !(oneProject && view === "projects");
  return isGroup ? (view as Group) : "summary";
}

/** The summary's totals: by week unless the address asks for months. "view=weekly" and "view=monthly" are old addresses. */
export function parseTrend(query: Record<string, unknown>): Trend {
  return query.view === "monthly" || query.by === "month" ? "monthly" : "weekly";
}

type TabsProps = { path: string; current: ReportArea; choice: PeriodChoice; oneProject?: boolean };

/** Attendance, Weekly reports, Time and Code reviews. A project has no Time, which is per person. */
export function AreaTabs({ path, current, choice, oneProject }: TabsProps) {
  const areas: [ReportArea, string][] = [
    ["attendance", "Attendance"],
    [WEEKLY_REPORTS, "Weekly reports"],
    ...(oneProject ? [] : [[TIME, "Time"] as [ReportArea, string]]),
    [REVIEWS, "Code reviews"],
  ];
  return (
    <Tabs
      label="Reports"
      look="switch"
      tabs={areas.map(([key, label]) => ({
        // Time has its own page, because its ranges are others. Code reviews choose their own period.
        href:
          key === TIME
            ? withParams("/reports/time", choice)
            : key === REVIEWS
              ? withParams(path, { view: key })
              : withParams(path, { ...choice, view: key === "attendance" ? undefined : key }),
        label,
        current: key === current,
      }))}
    />
  );
}

/** Group by, under Attendance. */
function GroupTabs({ path, current, choice, oneProject }: { path: string; current: ReportView; choice: PeriodChoice; oneProject: boolean }) {
  const views = Object.entries({ summary: "Summary", ...groups }).filter(([key]) => !(oneProject && key === "projects"));
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <span id="group-by" className="text-muted-foreground">
        Group by
      </span>
      <Tabs
        label="Group by"
        look="switch"
        tabs={views.map(([key, label]) => ({
          href: withParams(path, { ...choice, view: key === "summary" ? undefined : key }),
          label,
          current: key === current,
        }))}
      />
    </div>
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

type ReportProps = { choice: PeriodChoice; project?: ProjectDetails; view: ReportView; trend: Trend; path: string };

export async function Report({ choice, project, view, trend, path }: ReportProps) {
  const report = await getReport({ ...choice, projectId: project?.id });
  const params = { project: project?.id ?? "all", ...choice };
  const { held, scheduled } = report.figures;
  const about = report.project?.name ?? "all projects";
  const link = { meetings: "/meetings", employees: "/reports/employees", register: "/reports/employees" };

  return (
    <>
      <GroupTabs path={path} current={view} choice={choice} oneProject={Boolean(project)} />
      <h2 className="text-base font-medium">{describePeriod(params.period, report)}</h2>
      {held === 0 && scheduled === 0 ? (
        <EmptyState icon={CalendarCheck} text="No meetings in this period" />
      ) : view === "summary" ? (
        <>
          <Summary report={report} />
          <section aria-labelledby="totals" className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <h3 id="totals" className="font-medium">
                Totals by {trend === "weekly" ? "week" : "month"}
              </h3>
              <Tabs
                label="Totals by"
                look="switch"
                tabs={[
                  { href: withParams(path, choice), label: "Week", current: trend === "weekly" },
                  { href: withParams(path, { ...choice, by: "month" }), label: "Month", current: trend === "monthly" },
                ]}
              />
            </div>
            <p className="text-xs text-muted-foreground">{hints[trend]}</p>
            <ReportTable caption={`${titles[trend]} totals`} table={reportTables[trend](report)} />
            <ExportLinks name={`${titles[trend].toLowerCase()} report`} report={trend} params={params} />
          </section>
        </>
      ) : (
        <section className="space-y-2">
          {hints[view] && <p className="text-xs text-muted-foreground">{hints[view]}</p>}
          {view === "register" ? (
            <RegisterReport caption={`${titles[view]} for ${about}`} table={reportTables.register(report)} link={link.register} />
          ) : (
            <ReportTable
              caption={`${titles[view]} for ${about}`}
              table={view === "meetings" ? reportTables.meetings(report, false) : reportTables[view](report)}
              link={view in link ? link[view as keyof typeof link] : undefined}
            />
          )}
          <ExportLinks name={`${titles[view].toLowerCase()} report`} report={view} params={params} />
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
