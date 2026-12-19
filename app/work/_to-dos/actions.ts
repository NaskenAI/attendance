"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireMember } from "@/lib/auth";
import { readFields, type FormState } from "@/lib/forms";
import { nobodyChosen, readSharing } from "@/lib/sharing";
import { createClient } from "@/lib/supabase/server";

export type ToDoState = FormState<"title" | "notes" | "due_on" | "project_id" | "people">;

const fields = z.object({
  title: z.string().trim().min(1, "Say what there is to do").max(200, "Use at most 200 characters"),
  notes: z.string().trim().max(2000, "Use at most 2,000 characters").transform((text) => text || null),
  due_on: z.union([z.literal("").transform(() => null), z.iso.date("Enter a date")]),
  project_id: z.union([z.literal("").transform(() => null), z.uuid()]),
});
const failed = "Not saved. Check your connection and try again.";

function finish(error: { code: string } | null, done: string, values?: ToDoState["values"]): ToDoState {
  revalidatePath("/work");
  revalidatePath("/calendar");
  revalidatePath("/my/project/calendar");
  if (!error) return { saved: done };
  return error.code === "42501" ? { values, errors: { project_id: ["You are not on this project any more"] } } : { values, message: failed };
}

/** The line at the top of the list: only a title and a date. */
export async function addToDo(_previous: ToDoState, formData: FormData): Promise<ToDoState> {
  await requireMember();
  const values = readFields(formData, ["title", "due_on"]);
  const parsed = fields.pick({ title: true, due_on: true }).safeParse(values);
  if (!parsed.success) return { values, errors: z.flattenError(parsed.error).fieldErrors };
  const { error } = await (await createClient()).from("to_dos").insert(parsed.data);
  return finish(error, "To-do added", values);
}

export async function saveToDo(id: string, _previous: ToDoState, formData: FormData): Promise<ToDoState> {
  await requireMember();
  const values = readFields(formData, ["title", "notes", "due_on", "project_id"]);
  const parsed = fields.safeParse(values);
  if (!parsed.success) return { values, errors: z.flattenError(parsed.error).fieldErrors };
  const { sharing = null, people, incomplete } = readSharing(formData);
  if (incomplete) return { values, ...nobodyChosen };
  const { error } = await (await createClient())
    .from("to_dos")
    .update({ ...parsed.data, sharing, shared_with: people })
    .eq("id", z.uuid().parse(id));
  return finish(error, "To-do saved", values);
}

export async function setDone(id: string, done: boolean): Promise<ToDoState> {
  await requireMember();
  return finish((await (await createClient()).from("to_dos").update({ done }).eq("id", z.uuid().parse(id))).error, "");
}

export async function deleteToDo(id: string): Promise<ToDoState> {
  await requireMember();
  return finish((await (await createClient()).from("to_dos").delete().eq("id", z.uuid().parse(id))).error, "");
}
