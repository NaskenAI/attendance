"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getViewer, homeFor } from "@/lib/auth";
import { startCollecting } from "@/lib/collect-activity";
import { createClient } from "@/lib/supabase/server";

/** Collects a report's activity again, for its author or an admin. */
export async function collectAgain(reportId: string): Promise<{ message?: string }> {
  const id = z.uuid().parse(reportId);
  const viewer = await getViewer();
  const isAdmin = homeFor(viewer) === "/";
  const supabase = await createClient();
  const [{ data: report }, { data: own }] = await Promise.all([
    supabase.from("weekly_reports").select("employee_id").eq("id", id).maybeSingle(),
    supabase.rpc("my_github"),
  ]);
  // Being able to read a report is not enough. It has to be their own, or they are an admin.
  const ownId = (own as { employee_id: string } | null)?.employee_id;
  if (!report || !(isAdmin || (ownId && ownId === report.employee_id))) {
    return { message: "You cannot do this. Reload the page." };
  }
  const result = await startCollecting(id, { retry: true });
  revalidatePath("/my/reports", "layout");
  revalidatePath("/reports", "layout");
  if (result === "limit") return { message: "This report has been collected too many times already." };
  if (result === "nothing") return { message: "Nothing was started. Reload the page and try again." };
  return {};
}

/** The database checks that it is their own account, or that they are an admin. */
export async function disconnectGitHub(employeeId: string): Promise<{ message?: string }> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("disconnect_github", { p_employee_id: z.uuid().parse(employeeId) });
  if (error) return { message: "Not disconnected. Reload the page and try again." };
  revalidatePath("/my/attendance");
  revalidatePath("/employees", "layout");
  return {};
}
