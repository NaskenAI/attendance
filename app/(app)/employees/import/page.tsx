import type { Metadata } from "next";
import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { getProject } from "@/lib/projects";
import { listEmployees } from "@/lib/employees";
import { ImportForm } from "./import-form";

export const metadata: Metadata = { title: "Add many employees" };

export default async function ImportEmployeesPage({ searchParams }: PageProps<"/employees/import">) {
  await requireAdmin();
  const item = await getProject((await searchParams).project);
  // Employee IDs are unique everywhere, so the preview checks every project.
  const employees = await listEmployees();
  return (
    <>
      <Link href={`/employees?project=${item.id}`} className="inline-flex min-h-11 items-center break-words text-accent underline">
        Back to {item.name}
      </Link>
      <h1 className="text-2xl font-bold">Add many employees</h1>
      <ImportForm
        projectId={item.id}
        existing={employees.map(({ full_name, employee_id, email, status, project }) => ({
          full_name,
          employee_id,
          email: status === "active" ? email : null,
          where: `${status === "archived" ? "an archived employee" : "an employee"} in ${
            project.id === item.id ? "this project" : project.name
          }`,
        }))}
      />
    </>
  );
}
