import "server-only";
import { notFound } from "next/navigation";
import { z } from "zod";
import type { PeriodChoice } from "@/lib/periods";
import { createClient } from "@/lib/database/server";
import type { ReportGrid, ReportWeek } from "@/lib/weekly-reports";

/** The signed-in employee's weeks, newest first. */
export async function getMyWeeks() {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_report_weeks");
  if (error) throw new Error("Could not load your reports", { cause: error });
  return data as ReportWeek[];
}

/** A report the viewer may read: their own, or any submitted one for an admin. */
export async function getWeeklyReport(reportId: unknown) {
  const id = z.uuid().safeParse(reportId);
  if (!id.success) notFound();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("weekly_reports")
    .select("id, employee_id, week_start, done, next_steps, blockers, status, due_on, late, submitted_at, reopened_at")
    .eq("id", id.data)
    .maybeSingle();
  if (error) throw new Error("Could not load the report", { cause: error });
  return data ?? notFound();
}

export async function getReportGrid({ projectId, period, from, to }: PeriodChoice & { projectId?: string }) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("weekly_report_grid", {
    p_project_id: projectId,
    p_period: period,
    p_from: from,
    p_to: to,
  });
  if (error) throw new Error("Could not load weekly reports", { cause: error });
  return (data as unknown as ReportGrid | null) ?? notFound();
}
