import type { Metadata } from "next";
import Link from "next/link";
import { GitHubActivity } from "@/components/github-activity";
import { ReportTextView } from "@/components/report-text";
import { WeekChip } from "@/components/week-chip";
import { requireAdmin } from "@/lib/auth";
import { formatDateTime, formatWeek } from "@/lib/dates";
import { createClient } from "@/lib/supabase/server";
import { getWeeklyReport } from "@/lib/weekly-report-data";
import { ReopenForm } from "./reopen-form";

export const metadata: Metadata = { title: "Weekly report" };

export default async function WeeklyReportPage({ params }: PageProps<"/reports/weekly/[reportId]">) {
  await requireAdmin();
  const report = await getWeeklyReport((await params).reportId);
  const supabase = await createClient();
  const { data: employee, error } = await supabase
    .from("employees")
    .select("full_name, project:projects!inner(id, name, timezone)")
    .eq("id", report.employee_id)
    .single();
  if (error) throw new Error("Could not load the employee", { cause: error });
  const { project } = employee;
  const reopened = report.status === "reopened";

  return (
    <div className="max-w-2xl space-y-5">
      <div className="space-y-2">
        <Link
          href={`/reports?project=${project.id}&view=weekly-reports`}
          className="inline-flex min-h-11 items-center break-words text-accent underline"
        >
          Weekly reports for {project.name}
        </Link>
        <h1 className="text-2xl font-bold break-words">{employee.full_name}</h1>
        <p className="text-lg">{formatWeek(report.week_start)}</p>
        <WeekChip status={reopened ? "reopened" : report.late ? "late" : "submitted"} />
        {report.submitted_at && (
          <p className="text-muted">
            {reopened ? "Last submitted" : "Submitted"} {formatDateTime(report.submitted_at, project.timezone)} (
            {project.timezone})
          </p>
        )}
      </div>
      {reopened && <p>The employee is changing this report. What is below may not be finished.</p>}
      <ReportTextView report={report} />
      {!reopened && <GitHubActivity reportId={report.id} employeeId={report.employee_id} viewer="admin" />}
      {!reopened && <ReopenForm id={report.id} />}
    </div>
  );
}
