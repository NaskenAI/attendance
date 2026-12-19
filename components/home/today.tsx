import Link from "next/link";
import { Today as TodayCell } from "@/app/(app)/projects/overview";
import { MyReport, NextMeeting } from "@/app/(employee)/my/project/home";
import { HomeSection } from "@/components/home/home-section";
import { ProjectMark } from "@/components/person";
import { timeForViewer } from "@/lib/dates";
import { getMyToday } from "@/lib/time-data";
import { getMyAccount } from "@/lib/my-account";
import { getMyProject, getProjectsOverview } from "@/lib/project-home";
import { getMyWeeks } from "@/lib/weekly-report-data";
import { employeeWork } from "@/lib/work";
import { getMyWork } from "@/lib/work-data";

/** For managers and the Owner: today's meetings in their projects, and any day still to record. */
export async function TodayForManagers({ owner }: { owner: boolean }) {
  const [{ projects }, { timezone }] = await Promise.all([getProjectsOverview(false), getMyToday()]);
  const due = projects.filter((project) => project.today || project.unrecorded);
  // The Owner starts projects; a manager waits to be given one.
  const none = projects.length === 0 ? (owner ? "No projects yet. Start one from Projects." : "You don't have access to any projects yet. Ask the owner.") : null;
  return (
    <HomeSection id="today" title="Today" empty={none ?? (due.length === 0 ? "No meetings today in your projects." : null)}>
      <ul className="divide-y border-y">
        {due.map((project) => (
          <li key={project.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-3 py-2">
            <Link href={`/projects/${project.id}`} className="flex min-w-0 items-center gap-3">
              <ProjectMark name={project.name} />
              <span className="min-w-0">
                <span className="link block truncate">{project.name}</span>
                {project.today && (
                  <span className="block text-xs text-muted-foreground">{timeForViewer(project.day, project.today.start_time, project.timezone, timezone)}</span>
                )}
              </span>
            </Link>
            <TodayCell project={project} />
          </li>
        ))}
      </ul>
    </HomeSection>
  );
}

/** For employees: their meeting, this week's report, and what waits on them. How their attendance goes is a quiet line at the bottom of Home. */
export async function TodayForEmployees() {
  const [account, project, weeks, work, { timezone }] = await Promise.all([getMyAccount(), getMyProject(), getMyWeeks(), getMyWork(), getMyToday()]);
  const waiting = work.assigned.length;
  return (
    <HomeSection id="today" title="Today" empty={null} action={<Link className="link inline-flex min-h-9 items-center" href="/my/project">Open {account.project_name}</Link>}>
      <dl className="divide-y rounded-md border md:grid md:grid-cols-3 md:divide-x md:divide-y-0">
        <div className="min-w-0 space-y-1 px-3 py-2">
          <dt className="text-xs text-muted-foreground">Next meeting</dt>
          <dd className="space-y-1">
            <NextMeeting project={project} projectZone={account.timezone} viewerZone={timezone} />
          </dd>
        </div>
        <div className="min-w-0 space-y-1 px-3 py-2">
          <dt className="text-xs text-muted-foreground">This week&apos;s report</dt>
          <dd className="space-y-2">
            <MyReport week={weeks[0]} />
          </dd>
        </div>
        <div className="min-w-0 space-y-1 px-3 py-2">
          <dt className="text-xs text-muted-foreground">Waiting on you</dt>
          <dd>
            {waiting === 0 ? "Nothing" : `${waiting} work ${waiting === 1 ? "item" : "items"}`}{" "}
            <Link href={employeeWork.waitingOnMe} className="link">
              {account.project_name} → Work
            </Link>
          </dd>
        </div>
      </dl>
    </HomeSection>
  );
}
