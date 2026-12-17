"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { canManage, requireManager } from "@/lib/access";
import { getMyGitHub } from "@/lib/activity-data";
import { startCollecting } from "@/lib/collect-activity";
import { getSyncState, listRepositories } from "@/lib/review-data";
import { createClient } from "@/lib/supabase/server";
import { refreshRepositories, startSync } from "@/lib/sync-reviews";

/** Collects a report's activity again, for its author or someone who manages the project. */
export async function collectAgain(reportId: string): Promise<{ message?: string }> {
  const id = z.uuid().parse(reportId);
  const supabase = await createClient();
  const [{ data: report }, { data: own }] = await Promise.all([
    supabase.from("weekly_reports").select("employee_id, employee:employees(project_id)").eq("id", id).maybeSingle(),
    supabase.rpc("my_github"),
  ]);
  // Being able to read a report is not enough. It has to be their own, or in a project they manage.
  const ownId = (own as { employee_id: string } | null)?.employee_id;
  const manages = report?.employee && (await canManage(report.employee.project_id));
  if (!report || !(manages || (ownId && ownId === report.employee_id))) {
    return { message: "You cannot do this. Reload the page." };
  }
  const result = await startCollecting(id, { retry: true });
  revalidatePath("/", "layout");
  if (result === "limit") return { message: "This report has been collected too many times already." };
  if (result === "nothing") return { message: "Nothing was started. Reload the page and try again." };
  return {};
}

/** The database checks that it is their own account, or that they manage the project. */
export async function disconnectGitHub(employeeId: string): Promise<{ message?: string }> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("disconnect_github", { p_employee_id: z.uuid().parse(employeeId) });
  if (error) return { message: "Not disconnected. Reload the page and try again." };
  revalidatePath("/", "layout");
  return {};
}

/** Reads the repositories that failed again: a project's, or those of the employee's own. */
export async function retrySync(projectId?: string) {
  let repositories: string[];
  if (projectId) {
    const id = z.uuid().parse(projectId);
    await requireManager(id);
    repositories = await listRepositories(id);
  } else {
    repositories = (await getMyGitHub())?.repositories ?? [];
  }
  const { failed } = await getSyncState(repositories);
  await startSync(failed, { force: true });
  revalidatePath("/", "layout");
}

/** Reads a project's repositories now, for someone who manages it. The database allows it once in 10 minutes for each. */
export async function refreshFromGitHub(projectId: string) {
  const id = z.uuid().parse(projectId);
  await requireManager(id);
  await refreshRepositories(await listRepositories(id));
  revalidatePath("/", "layout");
}
