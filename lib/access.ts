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
 * The viewer's own employee records: the present one, and those of projects they
 * moved from. A tech lead changes nothing about themselves, so the pages leave those
 * buttons out. Empty for admins.
 */
export const getOwnRecords = cache(async () => {
  if ((await getViewer())?.profile?.role !== "employee") return [];
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_records");
  if (error) throw new Error("Could not load your own records", { cause: error });
  return data;
});

/** The first crumb above a project's pages, named as "/" is in this viewer's menu. */
export async function homeCrumb() {
  const profile = (await getViewer())?.profile;
  return profile?.lead && profile.views.length === 0 ? { href: "/my/project", label: "My project" } : { href: "/projects", label: "Projects" };
}

/**
 * Whether the viewer sees this project only through a tech lead's View on other
 * projects: names only, nothing to change. Mirrors the SQL function is_guest_project.
 */
export async function isViewOnlyGuest(projectId: string) {
  const profile = (await getViewer())?.profile;
  return Boolean(profile?.lead && profile.lead.project_id !== projectId && profile.views.some(({ id }) => id === projectId));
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
