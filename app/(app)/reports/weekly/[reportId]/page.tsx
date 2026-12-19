import { findViewedPerson } from "@/lib/employees";
import { getProject } from "@/lib/projects";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { GitHubActivity } from "@/components/github-activity";
import { PageHeader } from "@/components/page-header";
import { ReportTextView } from "@/components/report-text";
import { TrackedTime } from "@/components/tracked-time";
import { WeekStatus } from "@/components/week-status";
import { canManage, getOwnRecords, homeCrumb } from "@/lib/access";
import { requireProjectViewer } from "@/lib/auth";
import { formatDateTime, formatWeek } from "@/lib/dates";
import { createClient } from "@/lib/supabase/server";
import { getWeeklyReport } from "@/lib/weekly-report-data";
import { ReopenForm } from "./reopen-form";

export const metadata: Metadata = { title: "Weekly report" };

export default async function WeeklyReportPage({ params }: PageProps<"/reports/weekly/[reportId]">) {
  await requireProjectViewer();
  const report = await getWeeklyReport((await params).reportId);
  const supabase = await createClient();
  const { data: found, error } = await supabase
    .from("employees")
    .select("full_name, project:projects!inner(id, name, timezone)")
    .eq("id", report.employee_id)
    .maybeSingle();
  if (error) throw new Error("Could not load the employee", { cause: error });
  // A tech lead viewing another project can't read its people's rows, only their names.
  const viewed = found ? null : await findViewedPerson(report.employee_id);
  const employee = found ?? (viewed && { full_name: viewed.full_name, project: await getProject(viewed.project_id) });
  if (!employee) notFound();
  const { project } = employee;
  const manages = await canManage(project.id);
  const isOwn = (await getOwnRecords()).includes(report.employee_id);
  const reopened = report.status === "reopened";

  return (
    <div className="max-w-2xl space-y-6">
      <PageHeader
        title={employee.full_name}
        crumbs={[
          await homeCrumb(),
          { href: `/projects/${project.id}`, label: project.name },
          { href: `/projects/${project.id}/reports?view=weekly-reports`, label: "Weekly reports" },
        ]}
        description={`Report for ${formatWeek(report.week_start)}.`}
      />
      <div className="flex flex-wrap items-baseline gap-x-4">
        <WeekStatus status={reopened ? "reopened" : report.late ? "late" : "submitted"} />
        {report.submitted_at && (
          <span className="text-muted-foreground">
            {reopened ? "Last submitted" : "Submitted"} {formatDateTime(report.submitted_at, project.timezone)}
          </span>
        )}
      </div>
      {reopened && <p>The employee is changing this report. What is below may not be finished.</p>}
      <TrackedTime employeeId={report.employee_id} week={report.week_start} />
      <ReportTextView report={report} />
      {!reopened && <GitHubActivity reportId={report.id} employeeId={report.employee_id} viewer="admin" timeZone={project.timezone} canRetry={manages} />}
      {!reopened &&
        manages &&
        (isOwn ? (
          <p className="text-muted-foreground">This is your own report. Only a manager can reopen it.</p>
        ) : (
          <ReopenForm id={report.id} />
        ))}
    </div>
  );
}
