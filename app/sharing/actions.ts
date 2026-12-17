"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireMember } from "@/lib/auth";
import { nobodyChosen, readSharing, sharedKinds, type SharedKind, type SharingState } from "@/lib/sharing";
import { createClient } from "@/lib/supabase/server";

/** Saves the viewer's usual setting for one kind of item. */
export async function saveSharing(kind: SharedKind, _previous: SharingState, formData: FormData): Promise<SharingState> {
  await requireMember();
  const { sharing, people, asBusy, incomplete } = readSharing(formData);
  if (!sharing) return { message: "Choose who can see it." };
  if (incomplete) return nobodyChosen;
  const { error } = await (await createClient())
    .from("sharing_settings")
    .upsert({ kind: z.enum(sharedKinds).parse(kind), sharing, shared_with: people, as_busy: kind === "event" && asBusy });
  revalidatePath("/", "layout");
  return error ? { message: "Not saved. Check your connection and try again." } : { saved: "Sharing saved" };
}
