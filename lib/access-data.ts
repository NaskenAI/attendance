import "server-only";
import type { AccessChoice } from "@/lib/access-levels";
import { createClient } from "@/lib/database/server";

/**
 * Every admin and tech lead, with their access to one project, or to every active one.
 * Only the super admin can read these rows.
 */
export async function listAccess(projectId?: string) {
  const supabase = await createClient();
  // Listed inside each person and no wider than needed: the database's API cuts any list at
  // 1,000 rows, and access left out would look like "None".
  const admins = supabase
    .from("profiles")
    .select("id, email, full_name, access:project_access!project_access_profile_id_fkey(project_id, level, project:projects!inner(archived))")
    .eq("role", "admin")
    .order("email");
  // Employees only where they have a level, which makes them a tech lead.
  const leads = supabase
    .from("profiles")
    .select("id, email, own_project, employee:employees!inner(full_name), access:project_access!project_access_profile_id_fkey!inner(project_id, level, project:projects!inner(archived))")
    .eq("role", "employee")
    .order("email");
  const [foundAdmins, foundLeads] = await Promise.all([
    projectId ? admins.eq("access.project_id", projectId) : admins.eq("access.project.archived", false),
    projectId ? leads.eq("access.project_id", projectId) : leads.eq("access.project.archived", false),
  ]);
  const error = foundAdmins.error ?? foundLeads.error;
  if (error || !foundAdmins.data || !foundLeads.data) throw new Error("Could not load access", { cause: error });

  const withLevels = (id: string, email: string, name: string | null, access: { project_id: string; level: AccessChoice }[]) => {
    const levels = new Map(access.map(({ project_id, level }) => [project_id, level]));
    return { id, email, name: name ?? email, levelIn: (project: string): AccessChoice => levels.get(project) ?? "none" };
  };
  return [
    ...foundAdmins.data.map(({ id, email, full_name, access }) => ({ ...withLevels(id, email, full_name, access), leads: null })),
    // A tech lead leads the project they are on; any other level is View on another project.
    ...foundLeads.data.map(({ id, email, own_project, employee, access }) => ({
      ...withLevels(id, email, employee?.full_name ?? null, access),
      leads: own_project ?? access[0].project_id,
    })),
  ];
}

/** The level of everyone who has one in a project, by sign-in account. For the super admin. */
export async function listLevels(projectId: string): Promise<Record<string, AccessChoice>> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("project_access").select("profile_id, level").eq("project_id", projectId);
  if (error) throw new Error("Could not load access", { cause: error });
  return Object.fromEntries(data.map(({ profile_id, level }) => [profile_id, level]));
}
