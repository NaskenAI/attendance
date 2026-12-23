"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireMember } from "@/lib/auth";
import { readFields, type FormState } from "@/lib/forms";
import { createClient } from "@/lib/database/server";

const tryAgain = "Not saved. Reload the page and try again.";
const text = (max: number, message: string) => z.string().trim().min(1, message).max(max, `Use ${max.toLocaleString("en")} characters or fewer`);
const optionalText = (max: number) => z.string().trim().max(max, `Use ${max.toLocaleString("en")} characters or fewer`);

function refresh() {
  revalidatePath("/", "layout");
}

export type ItemState = FormState<"project_id" | "title" | "details" | "assignee_id" | "due_on">;
const itemSchema = z.object({
  project_id: z.uuid("Choose a project"),
  title: text(200, "Say what you're asking for"),
  details: optionalText(4000),
  assignee_id: z.uuid("Choose who to ask"),
  due_on: z.iso.date("Enter a valid date"),
});

export async function createWorkItem(_previous: ItemState, formData: FormData): Promise<ItemState> {
  await requireMember();
  const values = readFields(formData, ["project_id", "title", "details", "assignee_id", "due_on"]);
  const parsed = itemSchema.safeParse(values);
  if (!parsed.success) return { values, errors: z.flattenError(parsed.error).fieldErrors };
  const { project_id, title, details, assignee_id, due_on } = parsed.data;
  const { data, error } = await (await createClient()).rpc("create_work_item", {
    p_project_id: project_id, p_title: title, p_details: details, p_assignee_id: assignee_id, p_due_on: due_on,
  });
  if (error?.code === "PT422") return { values, errors: { due_on: ["Choose who to ask from this project, and a date from today"] } };
  if (error) return { values, message: tryAgain };
  refresh();
  redirect(`/work/${data}?added=1`);
}

export type BlockerState = FormState<"project_id" | "what" | "why" | "unblocker_id" | "item_id">;
const blockerSchema = z.object({
  project_id: z.uuid("Choose a project"),
  what: text(200, "Say what is blocked"),
  why: text(2000, "Say why"),
  unblocker_id: z.uuid().or(z.literal("")).transform((value) => value || undefined),
  item_id: z.uuid().or(z.literal("")).transform((value) => value || undefined),
});

export async function raiseBlocker(_previous: BlockerState, formData: FormData): Promise<BlockerState> {
  await requireMember();
  const values = readFields(formData, ["project_id", "what", "why", "unblocker_id", "item_id"]);
  const parsed = blockerSchema.safeParse(values);
  if (!parsed.success) return { values, errors: z.flattenError(parsed.error).fieldErrors };
  const { project_id, what, why, unblocker_id, item_id } = parsed.data;
  const { data, error } = await (await createClient()).rpc("raise_blocker", {
    p_project_id: project_id, p_what: what, p_why: why, p_unblocker_id: unblocker_id, p_item_id: item_id,
  });
  if (error) return { values, message: tryAgain };
  refresh();
  redirect(`/work/blockers/${data}?added=1`);
}

export type NoteState = FormState<"note">;
const noteSchema = (required: boolean) => z.object({ note: required ? text(2000, "Write a note") : optionalText(2000) });

/** Updates, state changes, reassigning and cancelling: one form each, all with a note. */
export async function changeWorkItem(
  change: { kind: "update" } | { kind: "state"; state: "open" | "in_progress" | "done" | "declined" } | { kind: "reassign"; assignee: string } | { kind: "cancel" },
  id: string,
  _previous: NoteState,
  formData: FormData,
): Promise<NoteState> {
  await requireMember();
  const values = readFields(formData, ["note"]);
  const required = change.kind === "update" || (change.kind === "state" && change.state === "declined");
  const parsed = noteSchema(required).safeParse(values);
  if (!parsed.success) return { values, errors: z.flattenError(parsed.error).fieldErrors };
  const note = parsed.data.note || undefined;
  const supabase = await createClient();
  const item = z.uuid().parse(id);
  const { error } =
    change.kind === "update"
      ? await supabase.rpc("add_work_update", { p_item_id: item, p_note: note! })
      : change.kind === "state"
        ? await supabase.rpc("set_work_state", { p_item_id: item, p_state: change.state, p_note: note })
        : change.kind === "reassign"
          ? await supabase.rpc("reassign_work_item", { p_item_id: item, p_assignee_id: z.uuid().parse(change.assignee), p_note: note })
          : await supabase.rpc("cancel_work_item", { p_item_id: item, p_note: note });
  if (error) return { values, message: tryAgain };
  refresh();
  return {};
}

export async function takeBlocker(id: string): Promise<{ message?: string }> {
  await requireMember();
  const { data, error } = await (await createClient()).rpc("take_blocker", { p_blocker_id: z.uuid().parse(id) });
  if (error?.code === "PT409") return { message: "Someone is already on it, or it was resolved. Reload the page." };
  if (error) return { message: tryAgain };
  refresh();
  redirect(`/work/${data}?taken=1`);
}

export async function settleBlocker(kind: "resolve" | "reopen", id: string, _previous: NoteState, formData: FormData): Promise<NoteState> {
  await requireMember();
  const values = readFields(formData, ["note"]);
  const parsed = noteSchema(true).safeParse(values);
  if (!parsed.success) return { values, errors: z.flattenError(parsed.error).fieldErrors };
  const supabase = await createClient();
  const args = { p_blocker_id: z.uuid().parse(id), p_note: parsed.data.note };
  const { error } = kind === "resolve" ? await supabase.rpc("resolve_blocker", args) : await supabase.rpc("reopen_blocker", args);
  if (error) return { values, message: tryAgain };
  refresh();
  return {};
}

export async function markCaughtUp(): Promise<{ message?: string }> {
  await requireMember();
  const { error } = await (await createClient()).rpc("mark_caught_up");
  if (error) return { message: tryAgain };
  refresh();
  return {};
}
