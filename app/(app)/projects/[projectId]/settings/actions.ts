"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { parseRepository } from "@/lib/activity";
import { requireManager } from "@/lib/access";
import { requireProjectViewer } from "@/lib/auth";
import { readFields, type FormState } from "@/lib/forms";
import { createClient } from "@/lib/database/server";

export type RepositoryState = FormState<"repository">;

export async function addRepository(
  projectId: string,
  _previous: RepositoryState,
  formData: FormData,
): Promise<RepositoryState> {
  await requireProjectViewer();
  const project_id = z.uuid().parse(projectId);
  const values = readFields(formData, ["repository"]);
  const full_name = parseRepository(values.repository);
  const refuse = (message: string) => ({ values, errors: { repository: [message] } });
  if (!full_name) return refuse("Enter it as owner/name, such as NaskenAI/attendance");
  const supabase = await createClient();
  const { error, status } = await supabase.from("project_repositories").insert({ project_id, full_name });
  if (error?.code === "23505") return refuse("This repository is already in the list");
  if (error && status === 409) return refuse("A project can have at most 20 repositories");
  if (error) return { values, message: "Not added. Check your connection and try again." };
  revalidatePath("/", "layout");
  return { saved: `${full_name} added` };
}

export async function removeRepository(projectId: string, repositoryId: string) {
  await requireProjectViewer();
  const ids = z.object({ projectId: z.uuid(), repositoryId: z.uuid() }).parse({ projectId, repositoryId });
  const supabase = await createClient();
  const { error } = await supabase
    .from("project_repositories")
    .delete()
    .eq("id", ids.repositoryId)
    .eq("project_id", ids.projectId);
  if (error) throw new Error("Could not remove the repository", { cause: error });
  revalidatePath("/", "layout");
}

export type WorkSettingsState = FormState<"days">;

/** How many working days a new work item has by default. */
export async function saveWorkDueDays(projectId: string, _previous: WorkSettingsState, formData: FormData): Promise<WorkSettingsState> {
  await requireManager(z.uuid().parse(projectId));
  const values = readFields(formData, ["days"]);
  const parsed = z.coerce.number().int("Enter whole days").min(1, "At least 1 day").max(30, "At most 30 days").safeParse(values.days);
  if (!parsed.success) return { values, errors: { days: z.flattenError(parsed.error).formErrors } };
  const { error } = await (await createClient()).rpc("set_work_due_days", { p_project_id: projectId, p_days: parsed.data });
  if (error) return { values, message: "Not saved. Reload the page and try again." };
  revalidatePath(`/projects/${projectId}`, "layout");
  return { values, saved: "Setting saved" };
}
