import Link from "next/link";
import type { ReactNode } from "react";
import { ButtonLink } from "@/components/button-link";
import { NewestFiles } from "@/components/newest-files";
import { PageHeader } from "@/components/page-header";
import { Register } from "@/components/register";
import { Status, type StatusTone } from "@/components/status";
import { TeamReportTable } from "@/components/team-report-table";
import { WeekChip } from "@/components/week-chip";
import { requireEmployee } from "@/lib/auth";
import { formatDay, formatTime, formatWeek, zoneName } from "@/lib/dates";
import { getMyAccount, getMyAttendance } from "@/lib/my-account";
import { getMyProject, getMyRegister, type MyProject } from "@/lib/project-home";
import { asSentence, scheduleSentence } from "@/lib/schedule";
import { getTeamReports } from "@/lib/team-reports";
import { getMyWeeks } from "@/lib/weekly-report-data";
import { isWritable, type ReportWeek } from "@/lib/weekly-reports";

/** The employee start page. */
export async function MyProjectHome() {
  await requireEmployee();
  const [account, project, weeks, attendance, register] = await Promise.all([
    getMyAccount(),
    getMyProject(),
    getMyWeeks(),
    getMyAttendance({ period: "this-month", from: undefined, to: undefined }),
    getMyRegister(),
  ]);
  const { attended, expected } = attendance.employees[0];

  return (
    <div className="space-y-8">
      <PageHeader
        title={account.project_name}
        description={[
          project.description && asSentence(project.description),
          scheduleSentence(project.weekdays, project.start_time, account.timezone),
        ]
          .filter(Boolean)
          .join(" ")}
      />
      <dl className="divide-y divide-line rounded-lg border border-line bg-surface md:grid md:grid-cols-3 md:divide-x md:divide-y-0">
        <Part label="Next meeting">
          <NextMeeting project={project} zone={zoneName(account.timezone)} />
        </Part>
        <Part label="This week's report">
          <MyReport week={weeks[0]} />
        </Part>
        <Part label="Attendance this month">
          {expected === 0 ? (
            <p>No meetings yet</p>
          ) : (
            <p className="tabular-nums">
              {attended} of {expected} {expected === 1 ? "meeting" : "meetings"}
            </p>
          )}
          <Link href="/my/attendance" className="inline-flex min-h-11 items-center text-accent underline">
            My attendance
          </Link>
        </Part>
      </dl>
      <section className="space-y-2">
        <h2 className="text-lg font-semibold">My register</h2>
        {register.meetings.length > 0 ? (
          <Register register={register} caption="My register" />
        ) : (
          <p className="text-muted">No meetings have been held yet.</p>
        )}
      </section>
      <NewestFiles projectId={account.project_id} timeZone={account.timezone} path="/my/project/files" />
      {account.share_reports && <TeamReports />}
    </div>
  );
}

function Part({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0 space-y-1 px-4 py-3">
      <dt className="text-sm text-muted">{label}</dt>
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

function NextMeeting({ project, zone }: { project: MyProject; zone: string }) {
  const { today, next } = project;
  return (
    <>
      {today.map(({ start_time, status }, index) => (
        <div key={index}>
          <p>
            Today, {formatTime(start_time)} {zone}
          </p>
          <Status tone={todayStatuses[status].tone}>{todayStatuses[status].label}</Status>
        </div>
      ))}
      {next ? (
        <p className={today.length > 0 ? "text-muted" : ""}>
          {today.length > 0 && "Next: "}
          {formatDay(next.day)}, {formatTime(next.start_time)} {zone}
        </p>
      ) : (
        today.length === 0 && <p>None scheduled</p>
      )}
    </>
  );
}

function MyReport({ week }: { week?: ReportWeek }) {
  if (!week) return <p>Not used in this project</p>;
  const { status, week_start, due_on } = week;
  const action = !isWritable(status) ? "View" : status === "draft" || status === "reopened" ? "Continue" : "Write";
  return (
    <>
      <div>
        <WeekChip status={status} />
        {isWritable(status) && status !== "optional" && (
          <p className="text-muted">Due by the end of {formatDay(due_on)}</p>
        )}
      </div>
      <ButtonLink href={`/my/reports/${week_start}`} prefetch={false} variant={action === "View" ? "secondary" : "primary"}>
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
  return (
    <section className="space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-5">
        <h2 className="text-lg font-semibold">Team reports</h2>
        {week && (
          <Link href="/my/reports/team" className="inline-flex min-h-11 items-center text-accent underline">
            All team reports
          </Link>
        )}
      </div>
      {week ? (
        <>
          <p className="text-muted">{formatWeek(week)}</p>
          <TeamReportTable
            caption={`Team reports for ${formatWeek(week)}`}
            reports={reports.filter(({ week_start }) => week_start === week)}
          />
        </>
      ) : (
        <p className="text-muted">No one else has submitted a report yet.</p>
      )}
    </section>
  );
}
