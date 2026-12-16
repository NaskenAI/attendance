import type { Metadata } from "next";
import Link from "next/link";
import { AttendanceBars } from "@/components/attendance-bars";
import { ExportLinks } from "@/components/export-links";
import { ProjectPicker } from "@/components/project-picker";
import { ReportTable } from "@/components/report-table";
import { Tabs } from "@/components/tabs";
import { WeeklyChart } from "@/components/weekly-chart";
import { requireAdmin } from "@/lib/auth";
import { parsePeriod } from "@/lib/periods";
import { getProject, listProjects } from "@/lib/projects";
import type { AttendanceReport } from "@/lib/report";
import { getReport } from "@/lib/report-data";
import { byAttendance, describePeriod, reportTables, type ReportKind } from "@/lib/report-tables";
import { PeriodPicker } from "./period-picker";

export const metadata: Metadata = { title: "Reports" };

const tables = {
  employees: "Employees",
  meetings: "Meetings",
  weekly: "Weekly",
  monthly: "Monthly",
  projects: "Projects",
  register: "Register",
} as const satisfies Partial<Record<ReportKind, string>>;
type TableView = keyof typeof tables;

const hints: Partial<Record<TableView, string>> = {
  employees: "Lowest attendance first. Only meetings that were held count, from the day each person was added.",
  weekly: "Weeks run from Monday to Sunday. “Scheduled” covers dates up to today.",
  monthly: "“Scheduled” covers dates up to today.",
  register: "✓ is attended, ✕ is missed. Blank means the person was not expected.",
};

export default async function ReportsPage({ searchParams }: PageProps<"/reports">) {
  await requireAdmin();
  const params = await searchParams;
  const [projects, project] = await Promise.all([
    listProjects(),
    params.project === undefined || params.project === "all" ? undefined : getProject(params.project),
  ]);
  const choice = parsePeriod(params);
  const isTable = (view: unknown): view is TableView => typeof view === "string" && Object.hasOwn(tables, view);
  const view = isTable(params.view) && !(project && params.view === "projects") ? params.view : "summary";
  const keep = { project: project?.id ?? "all", view };

  return (
    <>
      <h1 className="text-2xl font-bold">Reports</h1>
      {projects.length === 0 ? (
        <p className="text-muted">
          No projects yet.{" "}
          <Link href="/projects/new" className="text-accent underline">
            Create a project
          </Link>{" "}
          to start.
        </p>
      ) : (
        <>
          <ProjectPicker projects={projects} selected={keep.project} path="/reports" withAll keep={{ ...choice, view }}>
            <PeriodPicker key={`${keep.project} ${choice.period}`} choice={choice} path="/reports" keep={keep} />
          </ProjectPicker>
          {choice.period === "project-start" && project && !project.start_date && (
            <p className="text-muted">
              This project has no start date, so all its meetings are shown.{" "}
              <Link href={`/projects/${project.id}`} className="text-accent underline">
                Set the start date
              </Link>
            </p>
          )}
          <Report
            report={await getReport({ ...choice, projectId: project?.id })}
            view={view}
            params={{ project: keep.project, ...choice }}
          />
        </>
      )}
    </>
  );
}

type ReportProps = {
  report: AttendanceReport;
  view: TableView | "summary";
  params: { project: string; period: string; from?: string; to?: string };
};

function Report({ report, view, params }: ReportProps) {
  const href = (next: string) =>
    `/reports?${new URLSearchParams(
      Object.entries({ ...params, view: next }).filter((entry): entry is [string, string] => entry[1] !== undefined),
    )}`;
  const views = Object.entries({ summary: "Summary", ...tables }).filter(([key]) => key !== "projects" || !report.project);
  const { held, scheduled } = report.figures;
  const about = report.project?.name ?? "all projects";
  const link = { meetings: "/meetings", employees: "/reports/employees", register: "/reports/employees" };

  return (
    <>
      <Tabs
        label="Report views"
        tabs={views.map(([key, label]) => ({ href: href(key), label, current: key === view }))}
      />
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

function Summary({ report }: { report: AttendanceReport }) {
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
