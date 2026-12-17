import "server-only";
import { notFound } from "next/navigation";
import { cache } from "react";
import { getViewer, requireAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

/**
 * The projects the viewer may change. The pages use this to leave out buttons
 * that would fail; the database decides, with the same rules.
 */
const getManaged = cache(async () => {
  const viewer = await getViewer();
  if (viewer?.profile?.role === "super_admin") return "all";
  if (viewer?.profile?.role !== "admin") return new Set<string>();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("project_access")
    .select("project_id")
    .eq("profile_id", viewer.userId)
    .eq("level", "manage");
  if (error) throw new Error("Could not load your access", { cause: error });
  return new Set(data.map(({ project_id }) => project_id));
});

export async function canManage(projectId: string) {
  const managed = await getManaged();
  return managed === "all" || managed.has(projectId);
}

export async function managesAnything() {
  const managed = await getManaged();
  return managed === "all" || managed.size > 0;
}

/** For pages that only change things. Someone who can only view the project gets "not found". */
export async function requireManager(projectId: string) {
  const profile = await requireAdmin();
  if (!(await canManage(projectId))) notFound();
  return profile;
}
