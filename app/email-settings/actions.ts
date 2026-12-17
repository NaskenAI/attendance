"use server";

import { revalidatePath } from "next/cache";
import { requireMember } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export type EmailSettingsState = { saved?: string; message?: string };

export async function saveEmailSettings(_previous: EmailSettingsState, formData: FormData): Promise<EmailSettingsState> {
  const profile = await requireMember();
  const supabase = await createClient();
  const { error } = await supabase.from("email_settings").upsert({
    profile_id: profile.id,
    digests: formData.get("digests") === "on",
    // Only admins have this choice, and the database ignores it for anyone else.
    submissions: profile.role !== "employee" && formData.get("submissions") === "on",
  });
  if (error) return { message: "Not saved. Check your connection and try again." };
  revalidatePath("/email-settings");
  return { saved: "Email settings saved." };
}
