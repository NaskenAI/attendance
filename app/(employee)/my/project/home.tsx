import { CalendarCheck, FileText } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { ButtonLink } from "@/components/button-link";
import { ConnectFirst, GitHubResultMessage } from "@/components/connect-first";
import { EmptyState } from "@/components/empty-state";
import { NewestFiles } from "@/components/newest-files";
import { ProjectKnowledge } from "@/components/project-knowledge";
import { PageHeader } from "@/components/page-header";
import { Register } from "@/components/register";
import { Status, type StatusTone } from "@/components/status";
import { TeamReportTable } from "@/components/team-report-table";
import { WeekStatus } from "@/components/week-status";
import { requireEmployee } from "@/lib/auth";
import { formatDay, formatWeek, timeForViewer } from "@/lib/dates";
import { getMyToday } from "@/lib/time-data";
import { getMyAccount, getMyAttendance } from "@/lib/my-account";
import { getMyProject, getMyRegister, type MyProject } from "@/lib/project-home";
import { asSentence, scheduleSentence } from "@/lib/schedule";
import { getMyGitHub } from "@/lib/activity-data";
import { getUnread } from "@/lib/attention-data";
import { isGitHubReady } from "@/lib/github";
import { githubMessage } from "@/lib/github-return";
import { getTeamReports } from "@/lib/team-reports";
import { getMyWeeks } from "@/lib/weekly-report-data";
import { isWritable, type ReportWeek } from "@/lib/weekly-reports";

/** The employee start page. */
export async function MyProjectHome({ github: result }: { github?: string | string[] }) {
  await requireEmployee();
  const [account, project, weeks, attendance, register, github] = await Promise.all([
    getMyAccount(),
    getMyProject(),
    getMyWeeks(),
    getMyAttendance({ period: "this-month", from: undefined, to: undefined }),
    getMyRegister(),
    getMyGitHub(),
  ]);
  // Their work only counts once GitHub knows who they are.
  const connectFirst = isGitHubReady() && github !== null && github.repositories.length > 0 && !github.login;
  const { attended, expected } = attendance.employees[0];

  return (
    <div className="space-y-6">
      <PageHeader help="myProject"
        title={account.project_name}
        description={[
          project.description && asSentence(project.description),
          scheduleSentence(project.weekdays, project.start_time, account.timezone),
        ]
          .filter(Boolean)
          .join(" ")}
        actions={isGitHubReady() && <ButtonLink href="/my/reviews/request">Request a review</ButtonLink>}
      />
      <GitHubResultMessage message={githubMessage(result)} />
      {connectFirst && <ConnectFirst back="/my/project" why="Until then, your work doesn't show in reviews or weekly reports." />}
      <dl className="divide-y divide-row-line rounded-lg border bg-card md:grid md:grid-cols-3 md:divide-x md:divide-y-0">
        <Part label="Next meeting">
          <NextMeeting project={project} projectZone={account.timezone} viewerZone={(await getMyToday()).timezone} />
        </Part>
        <Part label="This week's report">
          <MyReport week={weeks[0]} />
        </Part>
        <Part label="Attendance this month">
          {expected === 0 ? (
            <p>No meetings yet</p>
          ) : (
            <p>
              {attended} of {expected} {expected === 1 ? "meeting" : "meetings"}
            </p>
          )}
          <Link href="/my/attendance" className="link inline-flex min-h-9 items-center pointer-coarse:min-h-11">
            My attendance
          </Link>
        </Part>
      </dl>
      <section className="space-y-3">
        <h2 className="text-base font-medium">My register</h2>
        {register.meetings.length > 0 ? (
          <Register register={register} caption="My register" />
        ) : (
          <EmptyState icon={CalendarCheck} text="No meetings have been held yet" />
        )}
      </section>
      <NewestFiles projectId={account.project_id} timeZone={account.timezone} path="/my/project/files" canAdd />
      <ProjectKnowledge projectId={account.project_id} />
      {account.share_reports && <TeamReports />}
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

const todayStatuses: Record<MyProject["today"][number]["status"], { label: string; tone: StatusTone }> = {
  attended: { label: "You attended", tone: "good" },
  missed: { label: "You missed it", tone: "danger" },
  in_progress: { label: "In progress, not marked yet", tone: "neutral" },
  not_started: { label: "Not started", tone: "neutral" },
  cancelled: { label: "Cancelled", tone: "neutral" },
};

/** Times in the viewer's zone, with the project's in brackets where it differs. */
export function NextMeeting({ project, projectZone, viewerZone }: { project: MyProject; projectZone: string; viewerZone: string }) {
  const { today, next, day } = project;
  const at = (date: string, time: string) => timeForViewer(date, time, projectZone, viewerZone);
  return (
    <>
      {today.map(({ start_time, status }, index) => (
        <div key={index}>
          <p>
            Today, {at(day, start_time)}
          </p>
          <Status tone={todayStatuses[status].tone}>{todayStatuses[status].label}</Status>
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
        {isWritable(status) && status !== "optional" && (
          <p className="text-muted-foreground">Due by the end of {formatDay(due_on)}</p>
        )}
      </div>
      <ButtonLink href={`/my/reports/${week_start}`} prefetch={false} variant={action === "View" ? "outline" : "default"}>
        {action}
        <span className="sr-only"> the report for {formatWeek(week_start)}</span>
      </ButtonLink>
    </>
  );
}

/** The latest week anyone else has submitted for. */
async function TeamReports() {
  const reports = await getTeamReports();
  const week = reports[0]?.week_start;
  const unread = await getUnread("weekly_report", reports.map(({ report_id }) => report_id));
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <h2 className="text-base font-medium">Team reports</h2>
        {week && (
          <Link href="/my/reports/team" className="link inline-flex min-h-9 items-center pointer-coarse:min-h-11">
            All team reports
          </Link>
        )}
      </div>
      {week ? (
        <>
          <p className="text-muted-foreground">{formatWeek(week)}</p>
          <TeamReportTable
            caption={`Team reports for ${formatWeek(week)}`}
            reports={reports.filter(({ week_start }) => week_start === week)}
            unread={unread}
          />
        </>
      ) : (
        <EmptyState icon={FileText} text="No one else has submitted a report yet. When teammates submit theirs, they show here." />
      )}
    </section>
  );
}
