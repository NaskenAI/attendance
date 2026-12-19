"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { readKinds } from "@/lib/attention-state";
import { createClient } from "@/lib/supabase/server";

type Result = { message?: string };

const ids = z.array(z.uuid()).max(500);

/** "Mark all as read" on a list, with the rows it shows. */
export async function markAllRead(kind: string, list: string[]): Promise<Result> {
  const parsed = z.object({ kind: z.enum(readKinds), list: ids }).safeParse({ kind, list });
  if (!parsed.success) return { message: "Could not mark these as read" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("mark_read", { p_kind: parsed.data.kind, p_ids: parsed.data.list });
  if (error) return { message: "Could not mark these as read" };
  revalidatePath("/", "layout");
  return {};
}

/** The panel opened by itself; it won't again until the next sign-in. */
export async function panelOpened() {
  const supabase = await createClient();
  await supabase.rpc("attention_panel_opened");
}

export async function hideUntilTomorrow(key: string): Promise<Result> {
  if (!/^[a-z_]+:[0-9a-f-]{36}$/.test(key)) return { message: "Could not hide it" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("hide_todo", { p_key: key });
  if (error) return { message: error.code === "22023" ? "Overdue items and required reading can't be hidden" : "Could not hide it" };
  revalidatePath("/", "layout");
  return {};
}

export async function dismissTip(tip: string): Promise<Result> {
  if (!/^[a-z][a-z0-9-]{0,39}$/.test(tip)) return { message: "Could not hide the tip" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("dismiss_tip", { p_tip: tip });
  return error ? { message: "Could not hide the tip" } : {};
}

export type SettingsState = { saved?: string; message?: string };

/** One of the two settings at a time; the form carries the other one's current value so it stays as it is. */
export async function saveAttentionSettings(_previous: SettingsState, form: FormData): Promise<SettingsState> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_attention_settings", {
    p_show_tips: form.get("show_tips") === "on",
    p_morning_email: form.get("morning_email") === "on",
  });
  if (error) return { message: "Could not save your settings" };
  revalidatePath("/", "layout");
  return { saved: "Settings saved" };
}
