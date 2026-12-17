"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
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
