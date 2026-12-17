import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { peopleCrumbs } from "@/lib/addresses";
import { requireManager } from "@/lib/access";
import { getProject } from "@/lib/projects";
import { addEmployee } from "../actions";
import { EmployeeForm } from "../employee-form";

export const metadata: Metadata = { title: "Add employee" };

export default async function NewEmployeePage({ searchParams }: PageProps<"/employees/new">) {
  const item = await getProject((await searchParams).project);
  await requireManager(item.id);
  return (
    <>
      <PageHeader
        title="Add employee"
        crumbs={peopleCrumbs(item)}
        description="You can add another straight after."
      />
      <EmployeeForm save={addEmployee.bind(null, item.id)} submitLabel="Add employee" isNew />
    </>
  );
}
