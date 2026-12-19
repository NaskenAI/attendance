import { Users } from "lucide-react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { EmptyState } from "@/components/empty-state";
import { HowThisPageWorks } from "@/components/how-this-page-works";
import { NoProjects } from "@/components/no-projects";
import { PageHeader } from "@/components/page-header";
import { movedToProject } from "@/lib/addresses";
import { canManage } from "@/lib/access";
import { requireProjectViewer } from "@/lib/auth";
import { isFormer, listEmployees } from "@/lib/employees";
import { listOpenProjects, listProjects } from "@/lib/projects";
import { AddPerson } from "./add-person";
import { EmployeeList } from "./employee-list";
import { PeopleTabs } from "./people-tabs";


export const metadata: Metadata = { title: "People" };

/** Everyone, in every project. One project's people are in its People tab. */
export default async function EmployeesPage({ searchParams }: PageProps<"/employees">) {
  const { role } = await requireProjectViewer();
  const params = await searchParams;
  const moved = movedToProject(params, "people");
  if (moved) redirect(moved);
  const archived = params.show === "archived";
  const [all, projects] = await Promise.all([listEmployees(), listProjects()]);
  const employees = all.filter((employee) => isFormer(employee) === archived);
  // Someone can be added to an active project the viewer may change.
  const addable = (await Promise.all((await listOpenProjects()).map(async (project) => ((await canManage(project.id)) ? [project] : [])))).flat();

  if (projects.length === 0) {
    return (
      <>
        <PageHeader title="People" />
        <HowThisPageWorks part="people" />
        <NoProjects role={role} />
      </>
    );
  }
  return (
    <>
      <PageHeader
        title="People"
        description={`Everyone in ${role === "super_admin" ? "every project" : "your projects"}.`}
        actions={addable.length > 0 && <AddPerson projects={addable} />}
      />
      <PeopleTabs role={role} current={archived ? "former" : "employees"} />
      {employees.length > 0 ? (
        <EmployeeList key={String(archived)} caption="People in every project" employees={employees} showProject showLeft={archived} />
      ) : (
        <EmptyState icon={Users} text={archived ? "No archived employees" : "No active employees"} />
      )}
    </>
  );
}

