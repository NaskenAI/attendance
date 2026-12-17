import Link from "next/link";
import { ButtonLink } from "@/components/button-link";
import { DataTable, RowLink, type Row } from "@/components/data-table";
import { PageHeader } from "@/components/page-header";
import { PercentBar } from "@/components/percent-bar";
import { Status } from "@/components/status";
import { requireAdmin } from "@/lib/auth";
import { formatDay } from "@/lib/dates";
import { getProjectsOverview, type ProjectOverview } from "@/lib/project-home";
import { describeSchedule } from "@/lib/schedule";
import { StartScheduled } from "../meetings/scheduled-actions";
import { TodayStatusLine } from "../meetings/today";

/** The admin start page. Everything on it comes from one call. */
export async function ProjectsOverview({ archived = false }: { archived?: boolean }) {
  const { role } = await requireAdmin();
  const { projects, employee_requests, admin_requests } = await getProjectsOverview(archived);
  const waiting = employee_requests + admin_requests;

  return (
    <>
      {archived ? (
        <PageHeader title="Archived projects" crumbs={[{ href: "/", label: "Projects" }]} />
      ) : (
        <PageHeader
          title="Projects"
          actions={
            <ButtonLink href="/projects/new" variant="primary">
              New project
            </ButtonLink>
          }
        />
      )}
      {waiting > 0 && !archived && (
        <p className="flex flex-wrap items-center justify-between gap-x-4 rounded-lg border border-line bg-surface px-4 py-2">
          <Status tone="warn">
            {waiting} {waiting === 1 ? "person is" : "people are"} waiting for approval
          </Status>
          <ButtonLink
            href={role === "super_admin" && employee_requests === 0 ? "/admins" : "/admins/requests"}
            size="small"
          >
            Review
          </ButtonLink>
        </p>
      )}
      {projects.length > 0 ? (
        <DataTable
          caption={archived ? "Archived projects" : "Projects"}
          columns={[
            { label: "Project" },
            { label: "Today" },
            { label: "Attendance, 30 days" },
            { label: "Reports this week", numeric: true },
            { label: "People", numeric: true },
          ]}
          rows={projects.map((project) => projectRow(project, archived))}
        />
      ) : (
        <p className="text-muted">{archived ? "No archived projects." : "No projects yet. Create one to start."}</p>
      )}
      {!archived && (
        <Link href="/projects?show=archived" className="inline-flex min-h-11 items-center text-accent underline">
          Archived projects
        </Link>
      )}
    </>
  );
}

function projectRow(project: ProjectOverview, archived: boolean): Row {
  const { id, name, percent, people } = project;
  return {
    key: id,
    opens: true,
    cells: [
      <>
        <RowLink href={`/projects/${id}`}>{name}</RowLink>
        <span className="block text-muted">{describeSchedule(project.weekdays, project.start_time, project.timezone)}</span>
      </>,
      archived ? <span className="text-muted">Archived</span> : <Today project={project} />,
      percent === null ? (
        <span className="text-muted">None yet</span>
      ) : (
        <div className="max-w-36 space-y-1.5 tabular-nums">
          {percent}%
          <PercentBar percent={percent} />
        </div>
      ),
      <Reports key="reports" reports={project.reports} />,
      people,
    ],
  };
}

function Today({ project }: { project: ProjectOverview }) {
  const { id, name, day, today, unrecorded } = project;
  if (today) {
    return (
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <TodayStatusLine today={today} />
        <div className="relative z-1">
          {today.meeting_id ? (
            <ButtonLink href={`/meetings/${today.meeting_id}`} size="small">
              Open<span className="sr-only"> today&apos;s meeting for {name}</span>
            </ButtonLink>
          ) : (
            <StartScheduled projectId={id} date={day} label="Start" about={name} size="small" />
          )}
        </div>
      </div>
    );
  }
  if (!unrecorded) return <Status tone="neutral">No meeting today</Status>;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <Status tone="danger">{formatDay(unrecorded)} not recorded</Status>
      <div className="relative z-1">
        <StartScheduled projectId={id} date={unrecorded} label="Record" about={`${name}, ${formatDay(unrecorded)}`} size="small" />
      </div>
    </div>
  );
}

function Reports({ reports }: { reports: ProjectOverview["reports"] }) {
  if (!reports) return <span className="text-muted">Off</span>;
  if (reports.expected === 0) return <span className="text-muted">None due</span>;
  return (
    <>
      {reports.submitted} of {reports.expected} in
      {reports.missing > 0 && <span className="block text-danger">{reports.missing} missing</span>}
    </>
  );
}
