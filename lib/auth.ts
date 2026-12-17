import "server-only";
import { redirect } from "next/navigation";
import { cache } from "react";
import type { Database } from "@/lib/database.types";
import { createClient } from "@/lib/supabase/server";

export type Role = Database["public"]["Enums"]["user_role"];

/**
 * The signed-in user and their profile, read once per request. `profile` is
 * null when the database did not accept the account (see create_profile_for).
 */
export const getViewer = cache(async () => {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getClaims();
  const userId = auth?.claims.sub;
  if (!userId) return null;

  const { data: profile, error } = await supabase
    .from("profiles")
    .select("id, email, full_name, organisation, request_reason, role")
    .eq("id", userId)
    .maybeSingle();
  if (error) throw new Error("Could not load your profile", { cause: error });
  return { userId, profile };
});

type Viewer = Awaited<ReturnType<typeof getViewer>>;

/**
 * Mirrors the SQL function is_admin. What an admin may do in a project is in lib/access.
 * Ask this, not where someone's home is: employees share "/".
 */
export const isAdmin = (viewer: Viewer) => ["super_admin", "admin"].includes(viewer?.profile?.role ?? "");

/** The page a viewer starts from. */
export function homeFor(viewer: Viewer) {
  if (!viewer) return "/sign-in";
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

/** Call in every admin page and action; a layout check alone is not enough. */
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
