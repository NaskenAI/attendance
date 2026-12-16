import type { Metadata } from "next";
import Link from "next/link";
import { ButtonLink } from "@/components/button-link";
import { ProjectPicker } from "@/components/project-picker";
import { Tabs } from "@/components/tabs";
import { requireAdmin } from "@/lib/auth";
import { chooseProject } from "@/lib/projects";
import { listEmployees } from "@/lib/employees";
import { EmployeeList } from "./employee-list";

export const metadata: Metadata = { title: "Employees" };

export default async function EmployeesPage({ searchParams }: PageProps<"/employees">) {
  await requireAdmin();
  const params = await searchParams;
  const { projects, selected } = await chooseProject(params.project);

  return (
    <>
      <h1 className="text-2xl font-bold">Employees</h1>
      {projects.length === 0 ? (
        <p className="text-muted">
          No projects yet.{" "}
          <Link href="/projects/new" className="text-accent underline">
            Create a project
          </Link>{" "}
          before adding employees.
        </p>
      ) : (
        <ProjectPicker projects={projects} selected={selected?.id} path="/employees" />
      )}
      {selected && (
        <ProjectEmployees
          projectId={selected.id}
          projectArchived={selected.archived}
          archived={params.show === "archived"}
          added={Number(params.added)}
        />
      )}
    </>
  );
}

type ProjectEmployeesProps = { projectId: string; projectArchived: boolean; archived: boolean; added: number };

async function ProjectEmployees({ projectId, projectArchived, archived, added }: ProjectEmployeesProps) {
  const all = await listEmployees(projectId);
  const employees = all.filter((employee) => (employee.status === "archived") === archived);
  const link = `/employees?project=${projectId}`;

  return (
    <>
      {added > 0 && (
        <p role="status" className="font-medium">
          ✓ {added} {added === 1 ? "employee" : "employees"} added.
        </p>
      )}
      {projectArchived ? (
        <p className="text-muted">
          This project is archived.{" "}
          <Link href={`/projects/${projectId}`} className="text-accent underline">
            Restore it
          </Link>{" "}
          to add employees.
        </p>
      ) : (
        <div className="flex flex-wrap gap-3">
          <ButtonLink href={`/employees/new?project=${projectId}`} variant="primary">
            Add employee
          </ButtonLink>
          <ButtonLink href={`/employees/import?project=${projectId}`}>Add many</ButtonLink>
        </div>
      )}
      <Tabs
        label="Employee lists"
        tabs={[
          { href: link, label: "Active", current: !archived },
          { href: `${link}&show=archived`, label: "Archived", current: archived },
        ]}
      />
      {employees.length > 0 ? (
        <EmployeeList key={String(archived)} employees={employees} />
      ) : (
        <p className="text-muted">
          {archived ? (
            "No archived employees."
          ) : projectArchived || all.length > 0 ? (
            "No active employees."
          ) : (
            <>
              No employees yet.{" "}
              <Link href={`/employees/import?project=${projectId}`} className="text-accent underline">
                Add employees
              </Link>
            </>
          )}
        </p>
      )}
    </>
  );
}
