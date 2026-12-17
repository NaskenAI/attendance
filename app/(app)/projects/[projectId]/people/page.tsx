import type { Metadata } from "next";
import Link from "next/link";
import { EmployeeList } from "@/app/(app)/employees/employee-list";
import { ButtonLink } from "@/components/button-link";
import { Tabs } from "@/components/tabs";
import { requireAdmin } from "@/lib/auth";
import { listEmployees } from "@/lib/employees";
import { getRegister } from "@/lib/project-home";
import { getProject } from "@/lib/projects";

export const metadata: Metadata = { title: "People" };

export default async function PeoplePage({ params, searchParams }: PageProps<"/projects/[projectId]/people">) {
  await requireAdmin();
  const project = await getProject((await params).projectId);
  const { show, added: addedParam } = await searchParams;
  const archived = show === "archived";
  const added = Number(addedParam);
  const [all, register] = await Promise.all([listEmployees(project.id), getRegister(project.id)]);
  const employees = all.filter((employee) => (employee.status === "archived") === archived);
  const path = `/projects/${project.id}/people`;

  return (
    <>
      {added > 0 && (
        <p role="status" className="font-medium">
          {added} {added === 1 ? "employee" : "employees"} added.
        </p>
      )}
      {project.archived ? (
        <p className="text-muted">
          <Link href={`/projects/${project.id}/settings`} className="text-accent underline">
            Restore the project
          </Link>{" "}
          to add employees.
        </p>
      ) : (
        <div className="flex flex-wrap gap-3">
          <ButtonLink href={`/employees/new?project=${project.id}`}>Add employee</ButtonLink>
          <ButtonLink href={`/employees/import?project=${project.id}`}>Add many</ButtonLink>
        </div>
      )}
      <Tabs
        label="Employee lists"
        tabs={[
          { href: path, label: "Active", current: !archived },
          { href: `${path}?show=archived`, label: "Archived", current: archived },
        ]}
      />
      {employees.length > 0 ? (
        <EmployeeList key={String(archived)} caption={`People in ${project.name}`} employees={employees} register={register} />
      ) : (
        <p className="text-muted">
          {archived ? (
            "No archived employees."
          ) : project.archived || all.length > 0 ? (
            "No active employees."
          ) : (
            <>
              No employees yet.{" "}
              <Link href={`/employees/import?project=${project.id}`} className="text-accent underline">
                Add employees
              </Link>
            </>
          )}
        </p>
      )}
    </>
  );
}
