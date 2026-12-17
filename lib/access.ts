import "server-only";
import { notFound } from "next/navigation";
import { cache } from "react";
import { getViewer, requireProjectViewer } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

/**
 * The projects the viewer may change. The pages use this to leave out buttons
 * that would fail; the database decides, with the same rules.
 */
const getManaged = cache(async () => {
  const viewer = await getViewer();
  if (viewer?.profile?.role === "super_admin") return "all";
  const lead = viewer?.profile?.lead;
  if (lead) return new Set(lead.level === "manage" ? [lead.project_id] : []);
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

/**
 * The viewer's own employee record, when they are a tech lead. They change nothing
 * about themselves, so the pages leave those buttons out. Null for admins.
 */
export const getOwnRecord = cache(async () => {
  const viewer = await getViewer();
  if (!viewer?.profile?.lead) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.from("employees").select("id").eq("profile_id", viewer.userId).maybeSingle();
  if (error) throw new Error("Could not load your own record", { cause: error });
  return data?.id ?? null;
});

/** The first crumb above a project's pages, named as "/" is in this viewer's menu. */
export async function homeCrumb() {
  return { href: "/", label: (await getViewer())?.profile?.lead ? "My project" : "Projects" };
}

/** The pages above anything about one person in a project. */
export const peopleCrumbs = async ({ id, name }: { id: string; name: string }) => [
  await homeCrumb(),
  { href: `/projects/${id}`, label: name },
  { href: `/projects/${id}/people`, label: "People" },
];

/** For pages that only change things. Someone who can only view the project gets "not found". */
export async function requireManager(projectId: string) {
  const profile = await requireProjectViewer();
  if (!(await canManage(projectId))) notFound();
  return profile;
}
