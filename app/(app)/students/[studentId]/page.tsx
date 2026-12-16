import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { SubmitButton } from "@/components/button";
import { requireAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { setStudentStatus, updateStudent } from "../actions";
import { StudentForm } from "../student-form";
import { DeleteForm } from "./delete-form";

export const metadata: Metadata = { title: "Edit student" };

export default async function StudentPage({ params }: PageProps<"/students/[studentId]">) {
  const profile = await requireAdmin();
  const id = z.uuid().safeParse((await params).studentId);
  if (!id.success) notFound();

  const supabase = await createClient();
  const { data: student, error } = await supabase
    .from("students")
    .select("id, full_name, roll_number, email, phone, notes, status, class:classes!inner(id, name), attendance(count)")
    .eq("id", id.data)
    .maybeSingle();
  if (error) throw new Error("Could not load the student", { cause: error });
  if (!student) notFound();

  const archived = student.status === "archived";
  const marks = student.attendance[0]?.count ?? 0;

  return (
    <>
      <Link
        href={`/students?class=${student.class.id}`}
        className="inline-flex min-h-11 items-center break-words text-accent underline"
      >
        Back to {student.class.name}
      </Link>
      <h1 className="text-2xl font-bold break-words">
        {student.full_name}
        {archived && " (archived)"}
      </h1>
      <StudentForm
        save={updateStudent.bind(null, student.id)}
        submitLabel="Save student"
        initial={{
          full_name: student.full_name,
          roll_number: student.roll_number ?? "",
          email: student.email ?? "",
          phone: student.phone ?? "",
          notes: student.notes ?? "",
        }}
      />
      <section className="max-w-xl space-y-3 border-t border-line pt-5">
        <h2 className="text-lg font-semibold">{archived ? "Restore student" : "Archive student"}</h2>
        <p className="text-muted">
          {archived
            ? "Puts the student back on the active list."
            : "Takes the student off the active list. Past attendance is kept, and you can restore them."}
        </p>
        <form action={setStudentStatus.bind(null, student.id, archived ? "active" : "archived")}>
          <SubmitButton variant="secondary">{archived ? "Restore student" : "Archive student"}</SubmitButton>
        </form>
      </section>
      {profile.role === "super_admin" && (
        <section className="max-w-xl space-y-3 border-t border-line pt-5">
          <h2 className="text-lg font-semibold">Delete permanently</h2>
          <p className="text-muted">
            Deletes the student and {marks === 1 ? "1 attendance mark" : `${marks} attendance marks`}, and removes their
            details from the audit log. This cannot be undone.
          </p>
          <DeleteForm id={student.id} name={student.full_name} />
        </section>
      )}
    </>
  );
}
