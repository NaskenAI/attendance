import type { Metadata } from "next";
import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { getClass } from "@/lib/classes";
import { addStudent } from "../actions";
import { StudentForm } from "../student-form";

export const metadata: Metadata = { title: "Add student" };

export default async function NewStudentPage({ searchParams }: PageProps<"/students/new">) {
  await requireAdmin();
  const item = await getClass((await searchParams).class);
  return (
    <>
      <Link href={`/students?class=${item.id}`} className="inline-flex min-h-11 items-center break-words text-accent underline">
        Back to {item.name}
      </Link>
      <h1 className="text-2xl font-bold">Add student</h1>
      <StudentForm save={addStudent.bind(null, item.id)} submitLabel="Add student" />
    </>
  );
}
