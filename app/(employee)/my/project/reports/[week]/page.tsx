import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { GitHubActivity } from "@/components/github-activity";
import { PageHeader } from "@/components/page-header";
import { ReportTextView } from "@/components/report-text";
import { TrackedTime } from "@/components/tracked-time";
import { WeekStatus } from "@/components/week-status";
import { requireEmployee } from "@/lib/auth";
import { formatDateTime, formatDay, formatWeek } from "@/lib/dates";
import { getMyAccount } from "@/lib/my-account";
import { getMyWeeks, getWeeklyReport } from "@/lib/weekly-report-data";
import { isWritable } from "@/lib/weekly-reports";
import { ReportEditor } from "./report-editor";

export const metadata: Metadata = { title: "Weekly report" };

export default async function MyReportPage({ params }: PageProps<"/my/project/reports/[week]">) {
  const profile = await requireEmployee();
  const { week: start } = await params;
  const [account, weeks] = await Promise.all([getMyAccount(), getMyWeeks()]);
  const week = weeks.find(({ week_start }) => week_start === start) ?? notFound();
  const report = week.report_id ? await getWeeklyReport(week.report_id) : null;

  return (
    <div className="max-w-2xl space-y-6">
      <PageHeader
        title={formatWeek(week.week_start)}
        crumbs={[{ href: "/my/project", label: account.project_name }, { href: "/my/project/reports", label: "Weekly reports" }]}
        description={
          isWritable(week.status) && week.status !== "optional" && week.status !== "reopened"
            ? `What you did this week. Due by the end of ${formatDay(week.due_on)}.`
            : "What you did this week."
        }
      />
      <WeekStatus status={week.status} />
      <TrackedTime employeeId={report?.employee_id ?? account.id} week={week.week_start} />
      {isWritable(week.status) ? (
        <>
          {week.status === "reopened" && (
            <p>A manager reopened this report. Change what you need to, then submit it again.</p>
          )}
          <ReportEditor
            // Reopening starts the editor afresh. Saving a first draft must not: it would lose later typing.
            key={`${week.week_start} ${report?.reopened_at ?? ""}`}
            draftKey={`${profile.id} ${week.week_start} ${report?.reopened_at ?? ""}`}
            week={week.week_start}
            initial={{
              done: report?.done ?? "",
              next_steps: report?.next_steps ?? "",
              blockers: report?.blockers ?? "",
            }}
            reopened={week.status === "reopened"}
          />
        </>
      ) : (
        report && (
          <>
            <p className="text-muted-foreground">
              Submitted {report.submitted_at && formatDateTime(report.submitted_at, account.timezone)}. It is locked.
              If something is wrong, ask a manager to reopen it.
            </p>
            <ReportTextView report={report} />
            <GitHubActivity
              reportId={report.id}
              employeeId={report.employee_id}
              viewer="employee"
              canRetry
              timeZone={account.timezone}
            />
          </>
        )
      )}
    </div>
  );
}
