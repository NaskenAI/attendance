import "server-only";
import type { AccessChoice } from "@/lib/access-levels";
import { createClient } from "@/lib/supabase/server";

/**
 * Every admin, with their access to one project, or to every active one.
 * Only the super admin can read these rows.
 */
export async function listAdminAccess(projectId?: string) {
  const supabase = await createClient();
  // Listed inside each admin and no wider than needed: Supabase cuts any list at
  // 1,000 rows, and access left out would look like "None".
  const admins = supabase
    .from("profiles")
    .select("id, email, full_name, access:project_access!project_access_profile_id_fkey(project_id, level, project:projects!inner(archived))")
    .eq("role", "admin")
    .order("email");
  const { data, error } = await (projectId
    ? admins.eq("access.project_id", projectId)
    : admins.eq("access.project.archived", false));
  if (error) throw new Error("Could not load access", { cause: error });
  return data.map(({ id, email, full_name, access }) => {
    const levels = new Map(access.map(({ project_id, level }) => [project_id, level]));
    return {
      id,
      email,
      name: full_name ?? email,
      levelIn: (projectId: string): AccessChoice => levels.get(projectId) ?? "none",
    };
  });
}
