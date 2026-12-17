import { Users } from "lucide-react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { Tabs } from "@/components/tabs";
import { movedToProject } from "@/lib/addresses";
import { requireAdmin } from "@/lib/auth";
import { listEmployees } from "@/lib/employees";
import { EmployeeList } from "./employee-list";

export const metadata: Metadata = { title: "People" };

/** Everyone, in every project. One project's people are in its People tab. */
export default async function EmployeesPage({ searchParams }: PageProps<"/employees">) {
  await requireAdmin();
  const params = await searchParams;
  const moved = movedToProject(params, "people");
  if (moved) redirect(moved);
  const archived = params.show === "archived";
  const employees = (await listEmployees()).filter((employee) => (employee.status === "archived") === archived);

  return (
    <>
      <PageHeader title="People" description="Everyone in every project. To add someone, open their project and choose People." />
      <Tabs
        label="People lists"
        look="switch"
        tabs={[
          { href: "/employees", label: "Active", current: !archived },
          { href: "/employees?show=archived", label: "Archived", current: archived },
        ]}
      />
      {employees.length > 0 ? (
        <EmployeeList key={String(archived)} caption="People in every project" employees={employees} showProject />
      ) : (
        <EmptyState icon={Users} text={archived ? "No archived employees" : "No active employees"} />
      )}
    </>
  );
}
