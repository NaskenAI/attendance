import "server-only";
import { z } from "zod";
import { tidy } from "@/lib/student-import";
import { createClient } from "@/lib/supabase/server";

const PAGE_SIZE = 1000; // The most rows the API returns at once.

/** Every student in a class, archived ones included. */
export async function listStudents(classId: string) {
  const supabase = await createClient();
  const students = [];
  for (;;) {
    const { data, error } = await supabase
      .from("students")
      .select("id, full_name, roll_number, status")
      .eq("class_id", classId)
      .order("id")
      .range(students.length, students.length + PAGE_SIZE - 1);
    if (error) throw new Error("Could not load students", { cause: error });
    students.push(...data);
    if (data.length < PAGE_SIZE) return students;
  }
}

export const studentName = z
  .string()
  .transform(tidy)
  .pipe(z.string().min(1, "Enter the student's name").max(120, "Use 120 characters or fewer"));

export const rollNumber = z
  .string()
  .transform(tidy)
  .pipe(z.string().max(40, "Use 40 characters or fewer"))
  .transform((value) => value || null);
