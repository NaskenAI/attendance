"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireMember, requireProjectViewer } from "@/lib/auth";
import { readFields, type FormState } from "@/lib/forms";
import { createClient } from "@/lib/supabase/server";
import { BREAK, parseTarget, sharingLevels, type MyEntry, type Sharing } from "@/lib/time";
import { getMyTime } from "@/lib/time-data";
import { isTimeZone } from "@/lib/timezones";

type Result = { error?: string };
type DatabaseError = { code: string } | null;

const again = "Not saved. Check your connection and try again.";
const problems: Record<string, string> = {
  PT409: "Your clock changed somewhere else, so nothing was saved. What you see now is up to date.",
  PT422: "Check the times. An entry ends after it starts, is at most 24 hours long and cannot be in the future.",
  PT423: "Entries lock after 7 days. A manager who can edit the project can unlock its entries.",
  "23P01": "These times overlap with other time of yours. Nothing was saved.",
  "42501": "You can't track time on this project or label any more. Choose another.",
};

/** Shows the new state everywhere, because the clock is on every page. */
function finish(error: DatabaseError): Result {
  revalidatePath("/", "layout");
  return error ? { error: problems[error.code] ?? again } : {};
}

const asArguments = (key: string) => {
  const target = parseTarget(key);
  return { p_project_id: target?.project_id ?? undefined, p_label_id: target?.label_id ?? undefined };
};

export async function clockIn(target: string) {
  await requireMember();
  return finish((await (await createClient()).rpc("clock_in", asArguments(target))).error);
}

export async function switchWork(target: string) {
  await requireMember();
  return finish((await (await createClient()).rpc("switch_work", asArguments(target))).error);
}

export async function startBreak() {
  await requireMember();
  return finish((await (await createClient()).rpc("start_break")).error);
}

export async function endBreak(target: string) {
  await requireMember();
  return finish((await (await createClient()).rpc("end_break", asArguments(target))).error);
}

/** Stops the clock at once, and returns the day so that it can be checked. */
export async function clockOut(): Promise<Result & { entries?: MyEntry[] }> {
  await requireMember();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("clock_out");
  const result = finish(error);
  if (error) return result;
  return { entries: (await getMyTime(data as { from: string; to: string })).entries };
}

export async function saveClockNote(_previous: FormState<"note">, formData: FormData): Promise<FormState<"note">> {
  await requireMember();
  const values = readFields(formData, ["note"]);
  const { error } = finish((await (await createClient()).rpc("set_clock_note", { p_note: values.note.slice(0, 500) })).error);
  return error ? { values, message: error } : { saved: "Note saved" };
}

const localTime = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);

export async function answerForgotten(_previous: FormState<"stopped">, formData: FormData): Promise<FormState<"stopped">> {
  await requireMember();
  const values = readFields(formData, ["stopped"]);
  const stopped = localTime.safeParse(values.stopped.slice(0, 16));
  if (!stopped.success) return { values, errors: { stopped: ["Enter the day and time you stopped"] } };
  const { error } = await (await createClient()).rpc("answer_forgotten_clock", { p_stopped: stopped.data });
  const result = finish(error);
  if (error?.code === "PT422") return { values, errors: { stopped: ["Choose a time between when you clocked in and now"] } };
  return result.error ? { values, message: result.error } : { saved: "Clocked out" };
}

const entrySchema = z.object({
  id: z.uuid().optional(),
  source: z.uuid().optional(),
  target: z.string(),
  start: z.string().transform((value) => value.slice(0, 16)).pipe(localTime),
  end: z.string().transform((value) => value.slice(0, 16)).pipe(localTime),
  note: z.string().trim().max(500),
});
export type EntryInput = z.input<typeof entrySchema>;

/** Adds or changes entries of the viewer's own, all or none. */
export async function saveEntries(input: EntryInput[]): Promise<Result> {
  await requireMember();
  const entries = z.array(entrySchema).min(1).max(100).safeParse(input);
  if (!entries.success) return { error: "Fill in a start and an end for each entry." };
  if (entries.data.some(({ target }) => target !== BREAK && !parseTarget(target))) return { error: "Choose what each entry counts against." };
  const { error } = await (await createClient()).rpc("save_time", {
    p_entries: entries.data.map(({ target, ...entry }) => ({ ...entry, ...parseTarget(target), kind: target === BREAK ? "break" : "work" })),
  });
  return finish(error);
}

export async function deleteEntry(id: string): Promise<Result> {
  await requireMember();
  const { error } = await (await createClient()).rpc("delete_time", { p_entry_id: z.uuid().parse(id) });
  return finish(error);
}

/** Lets the person change an old entry on a project again. */
export async function unlockEntry(id: string): Promise<Result> {
  await requireProjectViewer();
  const { error } = await (await createClient()).rpc("unlock_time", { p_entry_id: z.uuid().parse(id) });
  revalidatePath("/", "layout");
  return error ? { error: "Not unlocked. Try again." } : {};
}

// Sharing ------------------------------------------------------------------------

function readSharing(formData: FormData) {
  const sharing = z.enum(Object.keys(sharingLevels) as [Sharing, ...Sharing[]]).safeParse(formData.get("sharing")).data;
  const people = sharing === "people" ? z.array(z.uuid()).max(50).safeParse(formData.getAll("people")).data : [];
  return { sharing, people: people ?? [] };
}

type SharingState = FormState<"people">;

export async function shareEntry(id: string, _previous: SharingState, formData: FormData): Promise<SharingState> {
  await requireMember();
  const { sharing, people } = readSharing(formData);
  if (sharing === "people" && people.length === 0) return { errors: { people: ["Choose between 1 and 50 people"] } };
  const { error } = await (await createClient()).rpc("share_time", { p_entry_id: z.uuid().parse(id), p_sharing: sharing, p_people: people });
  revalidatePath("/time", "layout");
  return error ? { message: again } : { saved: "Sharing saved" };
}

export async function saveSharing(_previous: SharingState, formData: FormData): Promise<SharingState> {
  await requireMember();
  const { sharing, people } = readSharing(formData);
  if (!sharing) return { message: "Choose who can see your time." };
  if (sharing === "people" && people.length === 0) return { errors: { people: ["Choose between 1 and 50 people"] } };
  const { error } = await (await createClient()).from("sharing_settings").upsert({ kind: "time", sharing, shared_with: people });
  revalidatePath("/time", "layout");
  return error ? { message: again } : { saved: "Sharing saved" };
}

// Settings -----------------------------------------------------------------------

export type TimeSettingsState = FormState<"timezone" | "daily" | "weekly">;

/** Hours such as "7.5" as minutes. Nothing entered is null, and anything impossible undefined. */
function readHours(text: string, most: number) {
  if (text.trim() === "") return null;
  const hours = Number(text);
  const minutes = Math.round(hours * 60);
  return Number.isFinite(hours) && minutes >= 1 && hours <= most ? minutes : undefined;
}

export async function saveTimeSettings(_previous: TimeSettingsState, formData: FormData): Promise<TimeSettingsState> {
  await requireMember();
  const values = readFields(formData, ["timezone", "daily", "weekly"]);
  const daily = readHours(values.daily, 24);
  const weekly = readHours(values.weekly, 168);
  const errors = {
    ...(!isTimeZone(values.timezone) && { timezone: ["Choose a timezone"] }),
    ...(daily === undefined && { daily: ["Enter hours between 0 and 24, such as 7.5"] }),
    ...(weekly === undefined && { weekly: ["Enter hours between 0 and 168, such as 40"] }),
  };
  if (Object.keys(errors).length > 0) return { values, errors };
  const { error } = await (await createClient())
    .from("time_settings")
    .upsert({ timezone: values.timezone, daily_minutes: daily, weekly_minutes: weekly });
  revalidatePath("/", "layout");
  return error ? { values, message: again } : { values, saved: "Time settings saved" };
}

export async function setTimeZone(timezone: string): Promise<Result> {
  await requireMember();
  if (!isTimeZone(timezone)) return { error: again };
  const { error } = await (await createClient()).from("time_settings").upsert({ timezone });
  return finish(error);
}

export type LabelState = FormState<"name"> & { id?: string };

const labelName = (formData: FormData) => readFields(formData, ["name"]).name.trim().replace(/\s+/g, " ");

function labelProblem(error: { code: string }, name: string): LabelState {
  const values = { name };
  if (error.code === "23505") return { values, errors: { name: ["You already have a label with this name, perhaps one you put away"] } };
  if (error.code === "23514") return { values, errors: { name: ["Enter a name of up to 60 characters"] } };
  if (error.code === "PT409") return { values, errors: { name: ["You can have at most 100 labels"] } };
  return { values, message: again };
}

export async function addLabel(_previous: LabelState, formData: FormData): Promise<LabelState> {
  await requireMember();
  const name = labelName(formData);
  const { data, error } = await (await createClient()).from("time_labels").insert({ name }).select("id").single();
  if (error) return labelProblem(error, name);
  revalidatePath("/", "layout");
  return { saved: "Label added", id: data.id };
}

export async function renameLabel(id: string, _previous: LabelState, formData: FormData): Promise<LabelState> {
  await requireMember();
  const name = labelName(formData);
  const { error } = await (await createClient()).from("time_labels").update({ name }).eq("id", z.uuid().parse(id));
  if (error) return labelProblem(error, name);
  revalidatePath("/", "layout");
  return { saved: "Label renamed" };
}

/** A label that was put away keeps its time, and is no longer offered. */
export async function setLabelArchived(id: string, archived: boolean) {
  await requireMember();
  const { error } = await (await createClient()).from("time_labels").update({ archived }).eq("id", z.uuid().parse(id));
  if (error) throw new Error("Could not change the label", { cause: error });
  revalidatePath("/", "layout");
}
