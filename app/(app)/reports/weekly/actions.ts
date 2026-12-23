"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireProjectViewer } from "@/lib/auth";
import { createClient } from "@/lib/database/server";

export async function reopenReport(reportId: string): Promise<{ message?: string }> {
  await requireProjectViewer();
  const supabase = await createClient();
  const { error } = await supabase.rpc("reopen_report", { p_report_id: z.uuid().parse(reportId) });
  if (error) return { message: "Not reopened. Reload the page and try again." };
  revalidatePath("/", "layout");
  return {};
}
