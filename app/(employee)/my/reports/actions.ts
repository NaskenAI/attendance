"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireEmployee } from "@/lib/auth";
import { startCollecting } from "@/lib/collect-activity";
import { announceSubmission } from "@/lib/report-emails";
import { createClient } from "@/lib/supabase/server";
import { MAX_REPORT_TEXT, type ReportText } from "@/lib/weekly-reports";

const text = z.string().max(MAX_REPORT_TEXT);
const reportSchema = z.object({
  week: z.iso.date(),
  report: z.object({ done: text, next_steps: text, blockers: text }),
  submit: z.boolean(),
});

/** Saves a draft, or submits the report and locks it. Returns a message when it could not. */
export async function saveReport(week: string, report: ReportText, submit: boolean): Promise<{ error?: string }> {
  await requireEmployee();
  const parsed = reportSchema.safeParse({ week, report, submit });
  if (!parsed.success) return { error: "Not saved. Check the length of each box." };
  if (submit && !parsed.data.report.done.trim()) return { error: "Write what you did before submitting." };

  // The database checks that the week is theirs to write and not already submitted.
  const supabase = await createClient();
  const { data: reportId, error, status } = await supabase.rpc("save_my_report", {
    p_week_start: parsed.data.week,
    p_done: parsed.data.report.done,
    p_next_steps: parsed.data.report.next_steps,
    p_blockers: parsed.data.report.blockers,
    p_submit: submit,
  });
  if (status === 409) return { error: "This report was already submitted, perhaps in another tab. Reload the page." };
  if (error) return { error: "Not saved. Check your connection and try again." };
  // The report is safe by now. Whatever happens with GitHub or email does not change that.
  if (submit) await Promise.all([startCollecting(reportId), announceSubmission(reportId)]);
  // Also for drafts: going back in the browser must not bring up an older copy.
  revalidatePath("/my/reports", "layout");
  return {};
}
