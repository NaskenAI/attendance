import "server-only";
import { redirect } from "next/navigation";
import { cache } from "react";
import type { Database } from "@/lib/database.types";
import { createClient } from "@/lib/database/server";
import { getSession } from "@/lib/sign-in";

export type Role = Database["public"]["Enums"]["user_role"];

/**
 * The signed-in user and their profile, read once per request. `profile` is
 * null when the database did not accept the account (see create_profile_for).
 */
export const getViewer = cache(async () => {
  const session = await getSession();
  if (!session) return null;
  const supabase = await createClient();
  const userId = session.userId;

  const { data: profile, error } = await supabase
    .from("profiles")
    .select(
      "id, email, full_name, organisation, request_reason, role, access_ended_on, own_project, access:project_access!project_access_profile_id_fkey(project_id, level, project:projects(name))",
    )
    .eq("id", userId)
    .maybeSingle();
  if (error) throw new Error("Could not load your profile", { cause: error });
  if (!profile) return { userId, profile: null, ended: null };
  const { access, access_ended_on: ended, own_project, ...person } = profile;
  // Someone who left keeps their account, so that their history stays theirs, but can't use it.
  if (ended) return { userId, profile: null, ended };
  // An employee has a level as the tech lead of the project they are on, and then
  // perhaps View on others, which the Owner gave them.
  const own = profile.role === "employee" ? (access.find(({ project_id }) => project_id === own_project) ?? null) : null;
  const lead = own && { project_id: own.project_id, level: own.level };
  const views = lead
    ? access
        .filter(({ project_id, level, project }) => project_id !== lead.project_id && level === "view" && project)
        .map(({ project_id, project }) => ({ id: project_id, name: project!.name }))
        .sort((a, b) => a.name.localeCompare(b.name))
    : [];
  return { userId, profile: { ...person, lead, views }, ended: null };
});

type Viewer = Awaited<ReturnType<typeof getViewer>>;

/**
 * Mirrors the SQL function is_admin. What an admin may do in a project is in lib/access.
 * Ask this, not where someone's home is: employees share "/".
 */
const isAdmin = (viewer: Viewer) => ["super_admin", "admin"].includes(viewer?.profile?.role ?? "");

/** Mirrors the SQL function sees_projects: admins, and the tech lead of a project. */
export const seesProjects = (viewer: Viewer) => isAdmin(viewer) || Boolean(viewer?.profile?.lead);

/** The page a viewer starts from. */
export function homeFor(viewer: Viewer) {
  if (!viewer) return "/sign-in";
  if (viewer.ended) return "/access-ended";
  switch (viewer.profile?.role) {
    case "super_admin":
    case "admin":
    case "employee":
      return "/";
    case "pending":
      return "/pending";
    default:
      return "/not-approved";
  }
}

/**
 * Call in every page and action about a project; a layout check alone is not enough.
 * Which projects, and what can be changed in them, is in lib/access.
 */
export async function requireProjectViewer() {
  const viewer = await getViewer();
  if (!viewer?.profile || !seesProjects(viewer)) redirect(homeFor(viewer));
  return viewer.profile;
}

/** For what a tech lead may not do, such as deciding who joins. */
export async function requireAdmin() {
  const viewer = await getViewer();
  if (!viewer?.profile || !isAdmin(viewer)) redirect(homeFor(viewer));
  return viewer.profile;
}

/** Call in every employee page and action. */
export async function requireEmployee() {
  const viewer = await getViewer();
  if (viewer?.profile?.role !== "employee") redirect(homeFor(viewer));
  return viewer.profile;
}

/** For pages that admins and employees share. */
export async function requireMember() {
  const viewer = await getViewer();
  return viewer?.profile?.role === "employee" ? viewer.profile : requireAdmin();
}

export async function requireSuperAdmin() {
  const profile = await requireAdmin();
  if (profile.role !== "super_admin") redirect("/");
  return profile;
}
