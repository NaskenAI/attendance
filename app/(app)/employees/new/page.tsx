import type { Metadata } from "next";
import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { getProject } from "@/lib/projects";
import { addEmployee } from "../actions";
import { EmployeeForm } from "../employee-form";

export const metadata: Metadata = { title: "Add employee" };

export default async function NewEmployeePage({ searchParams }: PageProps<"/employees/new">) {
  await requireAdmin();
  const item = await getProject((await searchParams).project);
  return (
    <>
      <Link href={`/employees?project=${item.id}`} className="inline-flex min-h-11 items-center break-words text-accent underline">
        Back to {item.name}
      </Link>
      <h1 className="text-2xl font-bold">Add employee</h1>
      <EmployeeForm save={addEmployee.bind(null, item.id)} submitLabel="Add employee" isNew />
    </>
  );
}
