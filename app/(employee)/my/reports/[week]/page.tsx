import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { GitHubActivity } from "@/components/github-activity";
import { ReportTextView } from "@/components/report-text";
import { WeekChip } from "@/components/week-chip";
import { requireEmployee } from "@/lib/auth";
import { formatDateTime, formatDay, formatWeek } from "@/lib/dates";
import { getMyAccount } from "@/lib/my-account";
import { getMyWeeks, getWeeklyReport } from "@/lib/weekly-report-data";
import { isWritable } from "@/lib/weekly-reports";
import { ReportEditor } from "./report-editor";

export const metadata: Metadata = { title: "Weekly report" };

export default async function MyReportPage({ params }: PageProps<"/my/reports/[week]">) {
  const profile = await requireEmployee();
  const { week: start } = await params;
  const [account, weeks] = await Promise.all([getMyAccount(), getMyWeeks()]);
  const week = weeks.find(({ week_start }) => week_start === start) ?? notFound();
  const report = week.report_id ? await getWeeklyReport(week.report_id) : null;

  return (
    <div className="max-w-2xl space-y-5">
      <div className="space-y-2">
        <Link href="/my/reports" className="inline-flex min-h-11 items-center text-accent underline">
          Back to my reports
        </Link>
        <h1 className="text-2xl font-bold">{formatWeek(week.week_start)}</h1>
        <WeekChip status={week.status} />
      </div>
      {isWritable(week.status) ? (
        <>
          {week.status === "reopened" && (
            <p>An admin reopened this report. Change what you need to, then submit it again.</p>
          )}
          {week.status !== "optional" && week.status !== "reopened" && (
            <p className="text-muted">Due by the end of {formatDay(week.due_on)}.</p>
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
            <p className="text-muted">
              Submitted {report.submitted_at && formatDateTime(report.submitted_at, account.timezone)}. It is locked.
              If something is wrong, ask an admin to reopen it.
            </p>
            <ReportTextView report={report} />
            <GitHubActivity
              reportId={report.id}
              employeeId={report.employee_id}
              viewer="employee"
              timeZone={account.timezone}
            />
          </>
        )
      )}
    </div>
  );
}
