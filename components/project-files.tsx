import { FileList } from "@/components/file-list";
import { createClient } from "@/lib/supabase/server";

/** The links kept for a project. An employee always gets their own project's. */
export async function ProjectFiles({ projectId, timeZone }: { projectId: string; timeZone: string }) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("project_file_list", { p_project_id: projectId });
  if (error) throw new Error("Could not load files", { cause: error });
  return <FileList projectId={projectId} files={data} timeZone={timeZone} />;
}
