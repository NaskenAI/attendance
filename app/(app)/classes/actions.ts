"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { readFields, type FormState } from "@/lib/forms";
import { tidy } from "@/lib/student-import";
import { createClient } from "@/lib/supabase/server";
import { isTimeZone } from "@/lib/timezones";

const classSchema = z.object({
  name: z
    .string()
    .transform(tidy)
    .pipe(z.string().min(1, "Enter a class name").max(120, "Use 120 characters or fewer")),
  description: z
    .string()
    .trim()
    .max(500, "Use 500 characters or fewer")
    .transform((value) => value || null),
  timezone: z.string().refine(isTimeZone, "Choose a timezone from the list"),
  term_start_date: z
    .union([z.literal(""), z.iso.date("Enter a valid date")])
    .transform((value) => value || null),
  low_attendance_threshold: z
    .string()
    .trim()
    .regex(/^\d{1,3}$/, "Enter a whole number from 0 to 100")
    .transform(Number)
    .pipe(z.number().max(100, "Enter a whole number from 0 to 100")),
});

const fields = ["name", "description", "timezone", "term_start_date", "low_attendance_threshold"] as const;
export type ClassFormState = FormState<(typeof fields)[number]>;

const notSaved = "The class was not saved. Check your connection and try again.";

/** Creates a class when `classId` is null, otherwise updates it. */
export async function saveClass(
  classId: string | null,
  _previous: ClassFormState,
  formData: FormData,
): Promise<ClassFormState> {
  await requireAdmin();
  const id = z.uuid().nullable().parse(classId);
  const values = readFields(formData, fields);
  const parsed = classSchema.safeParse(values);
  if (!parsed.success) return { values, errors: z.flattenError(parsed.error).fieldErrors };

  const supabase = await createClient();
  if (id) {
    const { data, error } = await supabase.from("classes").update(parsed.data).eq("id", id).select("id");
    if (error || data.length === 0) return { values, message: notSaved };
    revalidatePath("/classes");
    return { values, saved: "Class saved." };
  }

  const { data, error } = await supabase.from("classes").insert(parsed.data).select("id").single();
  if (error) return { values, message: notSaved };
  revalidatePath("/classes");
  redirect(`/students?class=${data.id}`);
}

export async function setClassArchived(classId: string, archived: boolean) {
  await requireAdmin();
  const values = z.object({ id: z.uuid(), archived: z.boolean() }).parse({ id: classId, archived });
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("classes")
    .update({ archived: values.archived })
    .eq("id", values.id)
    .select("id");
  if (error || data.length === 0) throw new Error("Could not change the class", { cause: error });
  revalidatePath("/classes");
}
