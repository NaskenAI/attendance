"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireProjectViewer } from "@/lib/auth";
import { readFields, type FormState } from "@/lib/forms";
import { tidy } from "@/lib/employee-import";
import { createClient } from "@/lib/database/server";
import { isTimeZone } from "@/lib/timezones";

const projectSchema = z
  .object({
  name: z
    .string()
    .transform(tidy)
    .pipe(z.string().min(1, "Enter a project name").max(120, "Use 120 characters or fewer")),
  description: z
    .string()
    .trim()
    .max(500, "Use 500 characters or fewer")
    .transform((value) => value || undefined),
  timezone: z.string().refine(isTimeZone, "Choose a timezone from the list"),
  start_date: z
    .union([z.literal(""), z.iso.date("Enter a valid date")])
    .transform((value) => value || undefined),
  low_attendance_threshold: z
    .string()
    .trim()
    .regex(/^\d{1,3}$/, "Enter a whole number from 0 to 100")
    .transform(Number)
    .pipe(z.number().max(100, "Enter a whole number from 0 to 100")),
  weekdays: z
    .string()
    .regex(/^([1-7](,[1-7])*)?$/)
    .transform((value) => (value ? value.split(",").map(Number) : [])),
  start_time: z
    .union([z.literal(""), z.iso.time({ precision: -1, error: "Enter a valid time" })])
    .transform((value) => value || undefined),
  weekly_reports: z.string().transform((value) => value === "on"),
  report_due_weekday: z
    .string()
    .regex(/^[1-7]$/, "Choose a day")
    .transform(Number),
  share_reports: z.string().transform((value) => value === "on"),
  remind_day_before: z.string().transform((value) => value === "on"),
})
  .refine(({ weekdays, start_time }) => weekdays.length === 0 || start_time, {
    path: ["start_time"],
    error: "Enter the usual start time, or untick every day",
  });

const fields = ["name", "description", "timezone", "start_date", "low_attendance_threshold", "weekdays", "start_time", "weekly_reports", "report_due_weekday", "share_reports", "remind_day_before"] as const;
export type ProjectFormState = FormState<(typeof fields)[number]>;

const notSaved = "The project was not saved. Check your connection and try again.";

/** Creates a project when `projectId` is null, otherwise updates it. */
export async function saveProject(
  projectId: string | null,
  _previous: ProjectFormState,
  formData: FormData,
): Promise<ProjectFormState> {
  await requireProjectViewer();
  const id = z.uuid().nullable().parse(projectId);
  const values = readFields(formData, fields);
  const parsed = projectSchema.safeParse(values);
  if (!parsed.success) return { values, errors: z.flattenError(parsed.error).fieldErrors };

  const { low_attendance_threshold, weekdays, start_time, weekly_reports, report_due_weekday, share_reports, remind_day_before, ...project } = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_project", {
    p_id: id ?? undefined,
    p_name: project.name,
    p_description: project.description,
    p_timezone: project.timezone,
    p_start_date: project.start_date,
    p_threshold: low_attendance_threshold,
    p_weekdays: weekdays,
    p_start_time: start_time,
    p_weekly_reports: weekly_reports,
    p_report_due_weekday: report_due_weekday,
    p_share_reports: share_reports,
    p_remind_day_before: remind_day_before,
  });
  if (error || !data) return { values, message: notSaved };
  revalidatePath("/", "layout");
  if (!id) redirect(`/projects/${data}/people`);
  return { values, saved: "Project saved" };
}

export async function setProjectArchived(projectId: string, archived: boolean) {
  await requireProjectViewer();
  const values = z.object({ id: z.uuid(), archived: z.boolean() }).parse({ id: projectId, archived });
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("projects")
    .update({ archived: values.archived })
    .eq("id", values.id)
    .select("id");
  if (error || data.length === 0) throw new Error("Could not change the project", { cause: error });
  revalidatePath("/", "layout");
}
