import { FileText } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { ItemTable } from "@/app/work/work-tables";
import { AttendanceLine } from "@/components/attendance-line";
import { ButtonLink } from "@/components/button-link";
import { ListPart } from "@/components/list-part";
import { NewestFiles } from "@/components/newest-files";
import { Status } from "@/components/status";
import { TeamReportTable } from "@/components/team-report-table";
import { WeekStatus } from "@/components/week-status";
import { getUnread } from "@/lib/attention-data";
import { requireEmployee } from "@/lib/auth";
import { formatDay, formatWeek, timeForViewer } from "@/lib/dates";
import { getKnowledgeHome } from "@/lib/knowledge-data";
import { getMyAccount } from "@/lib/my-account";
import { getMyProject, type MyProject } from "@/lib/project-home";
import { getTeamReports } from "@/lib/team-reports";
import { getMyToday } from "@/lib/time-data";
import { getMyWeeks } from "@/lib/weekly-report-data";
import { isWritable, type ReportWeek } from "@/lib/weekly-reports";
import { getMyWork } from "@/lib/work-data";

/**
 * An employee's project at a glance: the next meeting, their report, what waits on them and what they
 * asked, the team's latest reports, the newest files and the project's Knowledge. Empty parts are left out.
 */
export async function MyProjectHome() {
  await requireEmployee();
  const [account, project, weeks, work, knowledge, { timezone }] = await Promise.all([
    getMyAccount(),
    getMyProject(),
    getMyWeeks(),
    getMyWork(),
    getKnowledgeHome(),
    getMyToday(),
  ]);
  const here = <T extends { project_id: string }>(list: T[]) => list.filter(({ project_id }) => project_id === account.project_id);
  const [waiting, asked] = [here(work.assigned), here(work.waiting_on)];
  const unread = await getUnread("work_item", [...waiting, ...asked].map(({ id }) => id));
  const pages = knowledge.projects.find(({ id }) => id === account.project_id)?.pages.filter(({ archived }) => !archived) ?? [];

  return (
    <div className="space-y-6">
      <dl className="divide-y divide-row-line rounded-lg border bg-card md:grid md:grid-cols-2 md:divide-x md:divide-y-0">
        <Part label="Next meeting">
          <NextMeeting project={project} projectZone={account.timezone} viewerZone={timezone} />
        </Part>
        <Part label="This week's report">
          <MyReport week={weeks[0]} />
        </Part>
      </dl>
      {waiting.length > 0 && (
        <ListPart title={`Waiting on me (${waiting.length})`}>
          <ItemTable caption="Waiting on me" items={waiting} show="creator" unread={unread} />
        </ListPart>
      )}
      {asked.length > 0 && (
        <ListPart title={`I asked (${asked.length})`}>
          <ItemTable caption="I asked" items={asked} show="assignee" unread={unread} />
        </ListPart>
      )}
      {account.share_reports && <TeamReports />}
      <NewestFiles projectId={account.project_id} timeZone={account.timezone} path="/my/project/files" canAdd hideEmpty />
      {pages.length > 0 && (
        <section aria-labelledby="project-knowledge" className="space-y-2">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4">
            <h2 id="project-knowledge" className="text-base font-medium">
              Knowledge
            </h2>
            <Link href={`/knowledge#project-${account.project_id}`} className="link inline-flex min-h-9 items-center pointer-coarse:min-h-11">
              All Knowledge
            </Link>
          </div>
          <ul className="space-y-1">
            {pages.map(({ id, title }) => (
              <li key={id}>
                <Link href={`/knowledge/${id}`} className="link inline-flex min-h-9 items-center pointer-coarse:min-h-11">
                  {title}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      <AttendanceLine />
    </div>
  );
}

function Part({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0 space-y-1 px-4 py-3">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="space-y-2">{children}</dd>
    </div>
  );
}

/** Plain words, no colour: how a meeting went is the employee's own business here. */
const todayStatuses: Record<MyProject["today"][number]["status"], string> = {
  attended: "You attended",
  missed: "You weren't marked present",
  in_progress: "In progress, not marked yet",
  not_started: "Not started",
  cancelled: "Cancelled",
};

/** Times in the viewer's zone, with the project's in brackets where it differs. */
export function NextMeeting({ project, projectZone, viewerZone }: { project: MyProject; projectZone: string; viewerZone: string }) {
  const { today, next, day } = project;
  const at = (date: string, time: string) => timeForViewer(date, time, projectZone, viewerZone);
  return (
    <>
      {today.map(({ start_time, status }, index) => (
        <div key={index}>
          <p>Today, {at(day, start_time)}</p>
          <Status tone="neutral">{todayStatuses[status]}</Status>
        </div>
      ))}
      {next ? (
        <p className={today.length > 0 ? "text-muted-foreground" : ""}>
          {today.length > 0 && "Next: "}
          {formatDay(next.day)}, {at(next.day, next.start_time)}
        </p>
      ) : (
        today.length === 0 && <p>None scheduled</p>
      )}
    </>
  );
}

export function MyReport({ week }: { week?: ReportWeek }) {
  if (!week) return <p>Not used in this project</p>;
  const { status, week_start, due_on } = week;
  const action = !isWritable(status) ? "View" : status === "draft" || status === "reopened" ? "Continue" : "Write";
  return (
    <>
      <div>
        <WeekStatus status={status} />
        {isWritable(status) && status !== "optional" && <p className="text-muted-foreground">Due by the end of {formatDay(due_on)}</p>}
      </div>
      <ButtonLink href={`/my/project/reports/${week_start}`} prefetch={false} variant={action === "View" ? "outline" : "default"}>
        {action}
        <span className="sr-only"> the report for {formatWeek(week_start)}</span>
      </ButtonLink>
    </>
  );
}

/** The latest week anyone else has submitted for. Left out until someone has. */
export async function TeamReports({ always = false }: { always?: boolean }) {
  const reports = await getTeamReports();
  const week = reports[0]?.week_start;
  if (!week && !always) return null;
  const unread = await getUnread("weekly_report", reports.map(({ report_id }) => report_id));
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <h2 className="text-base font-medium">Team reports</h2>
        {week && (
          <Link href="/my/project/reports/team" className="link inline-flex min-h-9 items-center pointer-coarse:min-h-11">
            All team reports
          </Link>
        )}
      </div>
      {week ? (
        <>
          <p className="text-muted-foreground">{formatWeek(week)}</p>
          <TeamReportTable caption={`Team reports for ${formatWeek(week)}`} reports={reports.filter(({ week_start }) => week_start === week)} unread={unread} />
        </>
      ) : (
        <p className="flex items-center gap-2 text-muted-foreground">
          <FileText aria-hidden="true" className="size-4" />
          No one else has submitted a report yet. When teammates submit theirs, they show here.
        </p>
      )}
    </section>
  );
}
