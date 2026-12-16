"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireAdmin, requireSuperAdmin } from "@/lib/auth";
import { readFields, type FormState } from "@/lib/forms";
import { MAX_IMPORT_ROWS, matchKey } from "@/lib/student-import";
import { rollNumber, studentName } from "@/lib/students";
import { createClient } from "@/lib/supabase/server";

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Use ${max} characters or fewer`)
    .transform((value) => value || null);

const studentSchema = z.object({
  full_name: studentName,
  roll_number: rollNumber,
  email: z
    .string()
    .trim()
    .pipe(z.union([z.literal(""), z.email("Enter a valid email address").max(254)]))
    .transform((value) => value || null),
  phone: z
    .string()
    .trim()
    .regex(/^$|^[+(\d][\d\s().-]{2,31}$/, "Enter a valid phone number")
    .transform((value) => value || null),
  notes: optionalText(1000),
});

const fields = ["full_name", "roll_number", "email", "phone", "notes"] as const;
export type StudentFormState = FormState<(typeof fields)[number]>;

const UNIQUE_VIOLATION = "23505";
const rollTaken = "Another student in this class, active or archived, has this roll number";
const notSaved = "The student was not saved. Check your connection and try again.";

async function isOpenClass(classId: string) {
  const supabase = await createClient();
  const { data } = await supabase.from("classes").select("id").eq("id", classId).eq("archived", false).maybeSingle();
  return data !== null;
}

export async function addStudent(
  classId: string,
  _previous: StudentFormState,
  formData: FormData,
): Promise<StudentFormState> {
  await requireAdmin();
  const class_id = z.uuid().parse(classId);
  const values = readFields(formData, fields);
  const parsed = studentSchema.safeParse(values);
  if (!parsed.success) return { values, errors: z.flattenError(parsed.error).fieldErrors };
  if (!(await isOpenClass(class_id))) return { values, message: "This class is archived. Restore it first." };

  const supabase = await createClient();
  const { error } = await supabase.from("students").insert({ class_id, ...parsed.data });
  if (error?.code === UNIQUE_VIOLATION) return { values, errors: { roll_number: [rollTaken] } };
  if (error) return { values, message: notSaved };
  revalidatePath("/students");
  return { saved: `${parsed.data.full_name} added. You can add another.` };
}

export async function updateStudent(
  studentId: string,
  _previous: StudentFormState,
  formData: FormData,
): Promise<StudentFormState> {
  await requireAdmin();
  const id = z.uuid().parse(studentId);
  const values = readFields(formData, fields);
  const parsed = studentSchema.safeParse(values);
  if (!parsed.success) return { values, errors: z.flattenError(parsed.error).fieldErrors };

  const supabase = await createClient();
  const { data, error } = await supabase.from("students").update(parsed.data).eq("id", id).select("id");
  if (error?.code === UNIQUE_VIOLATION) return { values, errors: { roll_number: [rollTaken] } };
  if (error || data.length === 0) return { values, message: notSaved };
  revalidatePath("/students");
  return { values, saved: "Student saved." };
}

export async function setStudentStatus(studentId: string, status: "active" | "archived") {
  await requireAdmin();
  const values = z.object({ id: z.uuid(), status: z.enum(["active", "archived"]) }).parse({ id: studentId, status });
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("students")
    .update({ status: values.status })
    .eq("id", values.id)
    .select("id");
  if (error || data.length === 0) throw new Error("Could not change the student", { cause: error });
  revalidatePath("/students");
}

export async function deleteStudent(
  studentId: string,
  _previous: FormState<"confirmation">,
  formData: FormData,
): Promise<FormState<"confirmation">> {
  await requireSuperAdmin();
  const id = z.uuid().parse(studentId);
  const values = readFields(formData, ["confirmation"]);
  const supabase = await createClient();
  const { data: student } = await supabase.from("students").select("full_name, class_id").eq("id", id).maybeSingle();
  if (!student) return { values, message: "This student no longer exists." };
  if (matchKey(values.confirmation) !== matchKey(student.full_name)) {
    return { values, errors: { confirmation: ["This does not match the student's name"] } };
  }

  const { data, error } = await supabase.from("students").delete().eq("id", id).select("id");
  if (error || data.length === 0) return { values, message: "The student was not deleted. Try again." };
  revalidatePath("/students");
  redirect(`/students?class=${student.class_id}`);
}

const importSchema = z
  .array(
    z.object({
      full_name: studentName,
      roll_number: z
        .string()
        .nullable()
        .transform((value) => value ?? "")
        .pipe(rollNumber),
    }),
  )
  .min(1)
  .max(MAX_IMPORT_ROWS);

/** Adds every row or none. Returns an error, or redirects to the class. */
export async function importStudents(
  classId: string,
  rows: { full_name: string; roll_number: string | null }[],
): Promise<{ error: string }> {
  await requireAdmin();
  const class_id = z.uuid().parse(classId);
  const parsed = importSchema.safeParse(rows);
  if (!parsed.success) return { error: "Some rows are not valid. No students were added." };
  if (!(await isOpenClass(class_id))) return { error: "This class is archived. Restore it first." };

  const supabase = await createClient();
  const { error } = await supabase.from("students").insert(parsed.data.map((row) => ({ class_id, ...row })));
  revalidatePath("/students");
  if (error?.code === UNIQUE_VIOLATION) {
    return { error: "A roll number is already in use. No students were added. Check the list again." };
  }
  if (error) return { error: "No students were added. Check your connection and try again." };
  redirect(`/students?class=${class_id}&added=${parsed.data.length}`);
}
