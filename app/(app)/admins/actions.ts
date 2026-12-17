"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { accessLevels, type AccessChoice } from "@/lib/access-levels";
import { requireSuperAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

const decisionSchema = z.object({
  id: z.uuid(),
  decision: z.enum(["approve", "reject", "revoke", "restore"]),
});

export type DecisionState = { error?: string };

export async function decideAccess(_previous: DecisionState, formData: FormData): Promise<DecisionState> {
  await requireSuperAdmin();
  const parsed = decisionSchema.safeParse({ id: formData.get("id"), decision: formData.get("decision") });
  if (!parsed.success) return { error: "That request was not valid." };

  const supabase = await createClient();
  const { error } = await supabase.rpc("decide_access", {
    p_profile_id: parsed.data.id,
    p_decision: parsed.data.decision,
  });
  revalidatePath("/", "layout");
  return error ? { error: "Not saved. Their access may have changed already; check the list and try again." } : {};
}

const accessSchema = z.object({
  profileId: z.uuid(),
  projectId: z.uuid(),
  level: z.enum(Object.keys(accessLevels) as [AccessChoice, ...AccessChoice[]]),
});
const accessNotSaved = { error: "Access not saved. Reload the page and try again." };

export async function setAccess(profileId: string, projectId: string, level: AccessChoice): Promise<DecisionState> {
  await requireSuperAdmin();
  const parsed = accessSchema.safeParse({ profileId, projectId, level });
  if (!parsed.success) return accessNotSaved;
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_project_access", {
    p_profile_id: parsed.data.profileId,
    p_project_id: parsed.data.projectId,
    p_level: parsed.data.level === "none" ? undefined : parsed.data.level,
  });
  revalidatePath("/", "layout");
  return error ? accessNotSaved : {};
}

export async function manageAllProjects(profileId: string): Promise<DecisionState> {
  await requireSuperAdmin();
  const supabase = await createClient();
  const { error } = await supabase.rpc("manage_all_projects", { p_profile_id: z.uuid().parse(profileId) });
  revalidatePath("/", "layout");
  return error ? accessNotSaved : {};
}
