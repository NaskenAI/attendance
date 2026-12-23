import "server-only";
import { createClient } from "@/lib/database/server";

/** The links kept for a project, newest first. The database gives an employee only their own project's. */
export async function getProjectFiles(projectId: string) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("project_file_list", { p_project_id: projectId });
  if (error) throw new Error("Could not load files", { cause: error });
  return data;
}
