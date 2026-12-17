import "server-only";
import type { AccessChoice } from "@/lib/access-levels";
import { createClient } from "@/lib/supabase/server";

/** Every admin, with their access to each project. Only the super admin can read these rows. */
export async function listAdminAccess() {
  const supabase = await createClient();
  const [admins, access] = await Promise.all([
    supabase.from("profiles").select("id, email, full_name").eq("role", "admin").order("email"),
    supabase.from("project_access").select("profile_id, project_id, level"),
  ]);
  if (admins.error || access.error) throw new Error("Could not load access", { cause: admins.error ?? access.error });
  const levels = new Map(access.data.map(({ profile_id, project_id, level }) => [`${profile_id} ${project_id}`, level]));
  return admins.data.map(({ id, email, full_name }) => ({
    id,
    email,
    name: full_name ?? email,
    levelIn: (projectId: string): AccessChoice => levels.get(`${id} ${projectId}`) ?? "none",
  }));
}
