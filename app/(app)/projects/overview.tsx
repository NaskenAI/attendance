import { Archive } from "lucide-react";
import Link from "next/link";
import { ButtonLink } from "@/components/button-link";
import { DataTable, RowLink, type Row } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { NoProjects } from "@/components/no-projects";
import { PageHeader } from "@/components/page-header";
import { PercentBar } from "@/components/percent-bar";
import { ProjectMark } from "@/components/person";
import { Status } from "@/components/status";
import { homeCrumb } from "@/lib/access";
import { requireProjectViewer } from "@/lib/auth";
import { formatDay } from "@/lib/dates";
import { getProjectsOverview, type ProjectOverview } from "@/lib/project-home";
import { describeSchedule } from "@/lib/schedule";
import { StartScheduled } from "../meetings/scheduled-actions";
import { TodayStatusLine } from "../meetings/today";

/** The projects list at /projects. Everything on it comes from one call. People waiting for approval are under Needs you and People. */
export async function ProjectsOverview({ archived = false }: { archived?: boolean }) {
  const { role, lead, views } = await requireProjectViewer();
  const { projects: found } = await getProjectsOverview(archived);
  // A tech lead with View on other projects: their own first, then the others.
  const marks = new Map<string, string>(lead && views.length > 0 ? [[lead.project_id, "Tech lead"], ...views.map(({ id }): [string, string] => [id, "View only"])] : []);
  const projects = marks.size > 0 ? [...found].sort((a, b) => Number(b.id === lead?.project_id) - Number(a.id === lead?.project_id)) : found;

  return (
    <>
      {archived ? (
        <PageHeader help="projects"
          title="Archived projects"
          crumbs={[await homeCrumb()]}
          description={`Their people, meetings and reports are kept.${role === "super_admin" ? " Restore one from its settings." : ""}`}
        />
      ) : (
        <PageHeader help="projects"
          title="Projects"
          description="How each project stands today, and over the last 30 days."
          actions={
            role === "super_admin" && (
              <ButtonLink href="/projects/new" variant="default">
                New project
              </ButtonLink>
            )
          }
        />
      )}
      {projects.length > 0 ? (
        <DataTable
          caption={archived ? "Archived projects" : "Projects"}
          sorted={marks.size > 0 ? undefined : 0}
          columns={[
            { label: "Project", sort: "asc" },
            { label: "Today" },
            { label: "Attendance, 30 days", sort: "asc" },
            { label: "Reports this week", numeric: true, sort: "desc" },
            { label: "People", numeric: true, sort: "desc" },
          ]}
          rows={projects.map((project) => projectRow(project, archived, marks.get(project.id)))}
        />
      ) : archived ? (
        <EmptyState icon={Archive} text="No archived projects" />
      ) : (
        <NoProjects role={role} />
      )}
      {!archived && (
        <Link href="/projects?show=archived" className="link inline-flex min-h-9 items-center pointer-coarse:min-h-11">
          Archived projects
        </Link>
      )}
    </>
  );
}

function projectRow(project: ProjectOverview, archived: boolean, mark?: string): Row {
  const { id, name, percent, people } = project;
  return {
    key: id,
    opens: true,
    values: [name, null, percent, project.reports?.submitted ?? null, people],
    cells: [
      <span key="name" className="flex items-start gap-3">
        <ProjectMark name={name} className="mt-1" />
        <span className="min-w-0">
          <RowLink href={`/projects/${id}`}>{name}</RowLink>
          {mark && <span className="block text-xs font-medium text-muted-foreground">{mark}</span>}
          <span className="block text-xs text-muted-foreground">
            {describeSchedule(project.weekdays, project.start_time, project.timezone)}
          </span>
        </span>
      </span>,
      archived ? <span className="text-muted-foreground">Archived</span> : <Today project={project} />,
      percent === null ? (
        <Nothing />
      ) : (
        <div className="max-w-36 space-y-1">
          {percent}%
          <PercentBar percent={percent} />
        </div>
      ),
      <Reports key="reports" reports={project.reports} />,
      people,
    ],
  };
}

/** Today's meeting for one project, with Open, Start or Record. Also on Home. */
export function Today({ project }: { project: ProjectOverview }) {
  const { id, name, can_manage, day, today, unrecorded, people } = project;
  // Nobody to take attendance for, so nothing to start.
  const startable = can_manage && people > 0;
  if (today) {
    return (
      <div className="flex flex-wrap md:flex-nowrap items-center gap-x-4 gap-y-2">
        <TodayStatusLine today={today} />
        <div className="relative z-1">
          {today.meeting_id ? (
            <ButtonLink href={`/meetings/${today.meeting_id}`}>
              Open<span className="sr-only"> today&apos;s meeting for {name}</span>
            </ButtonLink>
          ) : (
            startable && <StartScheduled projectId={id} date={day} label="Start" about={name} />
          )}
        </div>
      </div>
    );
  }
  if (!unrecorded) return <span className="text-muted-foreground">No meeting today</span>;
  return (
    <div className="flex flex-wrap md:flex-nowrap items-center gap-x-4 gap-y-2">
      <Status tone="danger">{formatDay(unrecorded)} not recorded</Status>
      {startable && (
        <div className="relative z-1">
          <StartScheduled projectId={id} date={unrecorded} label="Record" about={`${name}, ${formatDay(unrecorded)}`} />
        </div>
      )}
    </div>
  );
}

function Reports({ reports }: { reports: ProjectOverview["reports"] }) {
  if (!reports) return <span className="text-muted-foreground">Off</span>;
  if (reports.expected === 0) return <Nothing />;
  return (
    <>
      {reports.submitted} of {reports.expected} in
      {reports.missing > 0 && <span className="block text-destructive">{reports.missing} missing</span>}
    </>
  );
}

/** A column with no data yet: a quiet dash, read out as "None". */
function Nothing() {
  return (
    <span className="text-muted-foreground">
      <span aria-hidden="true">–</span>
      <span className="sr-only">None</span>
    </span>
  );
}
