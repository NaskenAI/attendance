import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ReportTextView } from "@/components/report-text";
import { WeekChip } from "@/components/week-chip";
import { requireEmployee } from "@/lib/auth";
import { formatWeek } from "@/lib/dates";
import { createClient } from "@/lib/supabase/server";
import { getWeeklyReport } from "@/lib/weekly-report-data";

export const metadata: Metadata = { title: "Team report" };

export default async function TeamReportPage({ params }: PageProps<"/my/reports/team/[reportId]">) {
  await requireEmployee();
  const report = await getWeeklyReport((await params).reportId);
  const supabase = await createClient();
  const { data: author, error } = await supabase.rpc("team_report_author", { p_report_id: report.id });
  if (error) throw new Error("Could not load the report", { cause: error });
  if (!author) notFound();

  return (
    <div className="max-w-2xl space-y-5">
      <div className="space-y-2">
        <Link href="/my/reports/team" className="inline-flex min-h-11 items-center text-accent underline">
          Back to team reports
        </Link>
        <h1 className="text-2xl font-bold break-words">{author}</h1>
        <p className="text-lg">{formatWeek(report.week_start)}</p>
        <WeekChip status={report.late ? "late" : "submitted"} />
      </div>
      <ReportTextView report={report} />
    </div>
  );
}
