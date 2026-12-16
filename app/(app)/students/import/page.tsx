import type { Metadata } from "next";
import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { getClass } from "@/lib/classes";
import { listStudents } from "@/lib/students";
import { ImportForm } from "./import-form";

export const metadata: Metadata = { title: "Add many students" };

export default async function ImportStudentsPage({ searchParams }: PageProps<"/students/import">) {
  await requireAdmin();
  const item = await getClass((await searchParams).class);
  const students = await listStudents(item.id);
  return (
    <>
      <Link href={`/students?class=${item.id}`} className="inline-flex min-h-11 items-center break-words text-accent underline">
        Back to {item.name}
      </Link>
      <h1 className="text-2xl font-bold">Add many students</h1>
      <ImportForm
        classId={item.id}
        existing={students.map(({ full_name, roll_number, status }) => ({
          full_name,
          roll_number,
          archived: status === "archived",
        }))}
      />
    </>
  );
}
