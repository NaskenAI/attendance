"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { requireMember } from "@/lib/auth";
import { readFields, type FormState } from "@/lib/forms";
import { hasSecretKey } from "@/lib/privileged";
import { nobodyChosen, readSharing } from "@/lib/sharing";
import { createClient } from "@/lib/supabase/server";

export type EventState = FormState<"title" | "starts_on" | "start_time" | "ends_on" | "end_time" | "project_id" | "location" | "notes" | "people">;

const text = (most: number) => z.string().trim().max(most, `Use at most ${most.toLocaleString("en-US")} characters`).transform((value) => value || undefined);
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Enter a time");
const fields = z.object({
  title: z.string().trim().min(1, "Give the event a title").max(200, "Use at most 200 characters"),
  starts_on: z.iso.date("Enter a date"),
  ends_on: z.iso.date("Enter a date"),
  project_id: z.union([z.literal("").transform(() => undefined), z.uuid()]),
  location: text(500),
  notes: text(2000),
});
const failed = "Not saved. Check your connection and try again.";

function refresh() {
  revalidatePath("/calendar");
  revalidatePath("/my/project/calendar");
}

export async function saveEvent(id: string | null, _previous: EventState, formData: FormData): Promise<EventState> {
  await requireMember();
  const values = readFields(formData, ["title", "starts_on", "start_time", "ends_on", "end_time", "project_id", "location", "notes"]);
  const allDay = formData.get("all_day") === "on";
  const parsed = (allDay ? fields : fields.extend({ start_time: time, end_time: time })).safeParse(values);
  if (!parsed.success) return { values, errors: z.flattenError(parsed.error).fieldErrors };
  const { title, starts_on, ends_on, project_id, location, notes } = parsed.data;
  const [start, end] = allDay ? [`${starts_on}T00:00`, `${ends_on}T00:00`] : [`${starts_on}T${values.start_time}`, `${ends_on}T${values.end_time}`];
  if (allDay ? end < start : end <= start) return { values, errors: { ends_on: ["The end must be after the start"] } };
  if (Date.parse(`${ends_on}T00:00Z`) - Date.parse(`${starts_on}T00:00Z`) >= 60 * 86_400_000) return { values, errors: { ends_on: ["An event can last at most 60 days"] } };
  const { sharing, people, asBusy, incomplete } = readSharing(formData);
  if (incomplete) return { values, ...nobodyChosen };
  const { error } = await (await createClient()).rpc("save_event", {
    p_id: id ? z.uuid().parse(id) : undefined,
    p_title: title,
    p_all_day: allDay,
    p_start: start,
    p_end: end,
    p_project_id: project_id,
    p_location: location,
    p_notes: notes,
    p_sharing: sharing,
    p_people: people,
    p_as_busy: asBusy,
  });
  refresh();
  if (!error) return { saved: id ? "Event saved" : "Event added" };
  if (error.code === "42501") return { values, errors: { project_id: ["You are not on this project any more"] } };
  if (error.code === "PT404") return { values, message: "This event was deleted." };
  // The clock skips an hour on the day summer time starts, so two times can turn out to be the same.
  if (error.code === "PT422" || error.code === "23514") return { values, errors: { ends_on: ["The end must be after the start"] } };
  return { values, message: failed };
}

export async function deleteEvent(id: string) {
  await requireMember();
  const { error } = await (await createClient()).from("events").delete().eq("id", z.uuid().parse(id));
  refresh();
  return error ? { message: "Not deleted. Check your connection and try again." } : {};
}

/** Makes a link and ends the one before. The link is shown once, because only a hash of it is kept. */
export async function makeCalendarLink(): Promise<{ link?: string; message?: string }> {
  await requireMember();
  const origin = (await headers()).get("origin");
  if (!origin || !hasSecretKey()) return { message: "Calendar links aren't set up on this site yet." };
  const { data, error } = await (await createClient()).rpc("new_calendar_link");
  revalidatePath("/calendar");
  revalidatePath("/my/project/calendar");
  return error ? { message: "No link was made. Check your connection and try again." } : { link: `${origin}/api/calendar/${data}.ics` };
}

export async function stopCalendarLink(): Promise<{ message?: string }> {
  await requireMember();
  const { error } = await (await createClient()).rpc("stop_calendar_link");
  revalidatePath("/calendar");
  revalidatePath("/my/project/calendar");
  return error ? { message: "Not turned off. Check your connection and try again." } : {};
}
