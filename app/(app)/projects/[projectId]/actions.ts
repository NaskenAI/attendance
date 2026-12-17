"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { parseRepository } from "@/lib/activity";
import { requireAdmin } from "@/lib/auth";
import { readFields, type FormState } from "@/lib/forms";
import { createClient } from "@/lib/supabase/server";

export type RepositoryState = FormState<"repository">;

export async function addRepository(
  projectId: string,
  _previous: RepositoryState,
  formData: FormData,
): Promise<RepositoryState> {
  await requireAdmin();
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
  revalidatePath(`/projects/${project_id}`);
  return { saved: `${full_name} added.` };
}

export async function removeRepository(projectId: string, repositoryId: string) {
  await requireAdmin();
  const ids = z.object({ projectId: z.uuid(), repositoryId: z.uuid() }).parse({ projectId, repositoryId });
  const supabase = await createClient();
  const { error } = await supabase
    .from("project_repositories")
    .delete()
    .eq("id", ids.repositoryId)
    .eq("project_id", ids.projectId);
  if (error) throw new Error("Could not remove the repository", { cause: error });
  revalidatePath(`/projects/${ids.projectId}`);
}
