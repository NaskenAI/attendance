"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireProjectViewer } from "@/lib/auth";
import { meetingName } from "@/lib/dates";
import { tidy } from "@/lib/employee-import";
import { readFields, type FormState } from "@/lib/forms";
import { createClient } from "@/lib/database/server";

const meetingSchema = z
  .object({
    meeting_date: z.iso.date("Enter a valid date"),
    start_time: z.iso.time({ precision: -1, error: "Enter a valid time" }),
    name: z.string().transform(tidy).pipe(z.string().max(120, "Use 120 characters or fewer")),
  })
  .transform((meeting) => ({ ...meeting, name: meeting.name || meetingName(meeting.meeting_date, meeting.start_time) }));

const fields = ["meeting_date", "start_time", "name"] as const;
export type MeetingFormState = FormState<(typeof fields)[number]>;

const UNIQUE_VIOLATION = "23505";

/** Creates a meeting, or opens the one already at this date and time. */
export async function startMeeting(
  projectId: string,
  _previous: MeetingFormState,
  formData: FormData,
): Promise<MeetingFormState> {
  await requireProjectViewer();
  const project_id = z.uuid().parse(projectId);
  const parsed = meetingSchema.safeParse(readFields(formData, fields));
  if (!parsed.success) return { errors: z.flattenError(parsed.error).fieldErrors };

  const supabase = await createClient();
  const created = await supabase
    .from("meetings")
    .insert({ project_id, ...parsed.data })
    .select("id")
    .maybeSingle();
  let id = created.data?.id;
  if (created.error?.code === UNIQUE_VIOLATION) {
    const existing = await supabase
      .from("meetings")
      .select("id")
      .eq("project_id", project_id)
      .eq("meeting_date", parsed.data.meeting_date)
      .eq("start_time", parsed.data.start_time)
      .maybeSingle();
    id = existing.data?.id;
  }
  if (!id) return { message: "The meeting was not started. Check your connection and try again." };
  revalidatePath("/", "layout");
  redirect(`/meetings/${id}`);
}

const scheduledDate = z.object({ projectId: z.uuid(), date: z.iso.date() });

/** Opens the meeting scheduled on a date, creating it if this is the first tap. */
export async function startScheduled(projectId: string, date: string): Promise<{ error?: string }> {
  await requireProjectViewer();
  const due = scheduledDate.parse({ projectId, date });
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_scheduled_meeting", { p_project_id: due.projectId, p_date: due.date });
  if (error) return { error: "The meeting was not started. Reload the page and try again." };
  revalidatePath("/", "layout");
  redirect(`/meetings/${data}`);
}

export async function cancelScheduled(
  projectId: string,
  date: string,
  _previous: FormState<"reason">,
  formData: FormData,
): Promise<FormState<"reason">> {
  await requireProjectViewer();
  const due = scheduledDate.parse({ projectId, date });
  const values = readFields(formData, ["reason"]);
  const reason = tidy(values.reason);
  if (!reason) return { values, errors: { reason: ["Enter a short reason"] } };
  if (reason.length > 200) return { values, errors: { reason: ["Use 200 characters or fewer"] } };
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_scheduled_meeting", {
    p_project_id: due.projectId,
    p_date: due.date,
    p_cancel_reason: reason,
  });
  if (error) return { values, message: "The meeting was not cancelled. Reload the page and try again." };
  // If someone started it first, the page now shows that meeting instead.
  revalidatePath("/", "layout");
  return {};
}

/** Marks a meeting done or not, or records a cancelled one as held after all. */
export async function changeStatus(meetingId: string, change: "done" | "reopen" | "held"): Promise<{ error?: string }> {
  await requireProjectViewer();
  const id = z.uuid().parse(meetingId);
  const changes = {
    done: { finished_at: new Date().toISOString() },
    reopen: { finished_at: null },
    held: { status: "held", cancel_reason: null },
  } as const;
  const supabase = await createClient();
  const { data, error } = await supabase.from("meetings").update(changes[change]).eq("id", id).select("id");
  if (error || data.length === 0) return { error: "Not saved. Check your connection and try again." };
  revalidatePath("/", "layout");
  return {};
}

export async function editMeeting(
  meetingId: string,
  _previous: MeetingFormState,
  formData: FormData,
): Promise<MeetingFormState> {
  await requireProjectViewer();
  const id = z.uuid().parse(meetingId);
  const parsed = meetingSchema.safeParse(readFields(formData, fields));
  if (!parsed.success) return { errors: z.flattenError(parsed.error).fieldErrors };

  const supabase = await createClient();
  const { data, error } = await supabase.from("meetings").update(parsed.data).eq("id", id).select("id");
  if (error?.code === UNIQUE_VIOLATION) {
    return { errors: { start_time: ["This project already has a meeting at that date and time"] } };
  }
  // For a tech lead: a day before they joined would remove their own absence.
  if (error?.code === "42501") return { message: "Only a manager can move a meeting you were expected at to a day before you joined." };
  if (error || data.length === 0) return { message: "The meeting was not saved. Check your connection and try again." };
  revalidatePath("/", "layout");
  return { saved: "Meeting saved" };
}

export async function deleteMeeting(meetingId: string): Promise<{ error?: string }> {
  await requireProjectViewer();
  const id = z.uuid().parse(meetingId);
  const supabase = await createClient();
  const { data, error } = await supabase.from("meetings").delete().eq("id", id).select("project_id").maybeSingle();
  if (error) return { error: "The meeting was not deleted. Check your connection and try again." };
  revalidatePath("/", "layout");
  redirect(data ? `/projects/${data.project_id}/meetings` : "/");
}
