import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { peopleCrumbs } from "@/lib/addresses";
import { requireManager } from "@/lib/access";
import { getProject } from "@/lib/projects";
import { listEmployees } from "@/lib/employees";
import { ImportForm } from "./import-form";

export const metadata: Metadata = { title: "Add many employees" };

export default async function ImportEmployeesPage({ searchParams }: PageProps<"/employees/import">) {
  const item = await getProject((await searchParams).project);
  await requireManager(item.id);
  // Employee IDs are unique everywhere. The preview checks every project this admin can see, and the database the rest.
  const employees = await listEmployees();
  return (
    <>
      <PageHeader
        title="Add many employees"
        crumbs={peopleCrumbs(item)}
        description="Paste a list or choose a file, check the preview, then add them all at once."
      />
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
