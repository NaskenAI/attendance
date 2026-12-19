import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/page-header";
import { ReportTextView } from "@/components/report-text";
import { WeekStatus } from "@/components/week-status";
import { markOpened } from "@/lib/attention-data";
import { requireEmployee } from "@/lib/auth";
import { getMyAccount } from "@/lib/my-account";
import { formatWeek } from "@/lib/dates";
import { createClient } from "@/lib/supabase/server";
import { getWeeklyReport } from "@/lib/weekly-report-data";

export const metadata: Metadata = { title: "Team report" };

export default async function TeamReportPage({ params }: PageProps<"/my/project/reports/team/[reportId]">) {
  await requireEmployee();
  const report = await getWeeklyReport((await params).reportId);
  const supabase = await createClient();
  const { data: author, error } = await supabase.rpc("team_report_author", { p_report_id: report.id });
  if (error) throw new Error("Could not load the report", { cause: error });
  if (!author) notFound();
  await markOpened("weekly_report", report.id);

  return (
    <div className="max-w-2xl space-y-6">
      <PageHeader
        title={author}
        crumbs={[
          { href: "/my/project", label: (await getMyAccount()).project_name },
          { href: "/my/project/reports", label: "Weekly reports" },
          { href: "/my/project/reports/team", label: "Team reports" },
        ]}
        description={`Report for ${formatWeek(report.week_start)}.`}
      />
      <WeekStatus status={report.late ? "late" : "submitted"} />
      <ReportTextView report={report} />
    </div>
  );
}
