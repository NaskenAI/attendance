import { Archive, Users } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { EmployeeList } from "@/app/(app)/employees/employee-list";
import { ButtonLink } from "@/components/button-link";
import { EmptyState } from "@/components/empty-state";
import { Tabs } from "@/components/tabs";
import { ToastFromAddress } from "@/components/toast-from-address";
import { canManage } from "@/lib/access";
import { listLevels } from "@/lib/access-data";
import { requireProjectViewer } from "@/lib/auth";
import { isFormer, listEmployees } from "@/lib/employees";
import { getRegister } from "@/lib/project-home";
import { getProject } from "@/lib/projects";

export const metadata: Metadata = { title: "People" };

export default async function PeoplePage({ params, searchParams }: PageProps<"/projects/[projectId]/people">) {
  const { role } = await requireProjectViewer();
  const project = await getProject((await params).projectId);
  const { show, added: addedParam } = await searchParams;
  const archived = show === "archived";
  const added = Number(addedParam);
  const [all, register] = await Promise.all([listEmployees(project.id), getRegister(project.id)]);
  const employees = all.filter((employee) => isFormer(employee) === archived);
  const path = `/projects/${project.id}/people`;

  const leads =
    role === "super_admin" && !archived ? { projectId: project.id, levels: await listLevels(project.id) } : undefined;
  const open = !project.archived && (await canManage(project.id));

  return (
    <>
      {added > 0 && <ToastFromAddress message={`${added} ${added === 1 ? "person" : "people"} added`} />}
      {project.archived && role === "super_admin" && (
        <p className="text-muted-foreground">
          <Link href={`/projects/${project.id}/settings`} className="link">
            Restore the project
          </Link>{" "}
          to add people.
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <Tabs
          label="People lists"
          look="switch"
          tabs={[
            { href: path, label: "Active", current: !archived },
            { href: `${path}?show=archived`, label: "Archived", current: archived },
          ]}
        />
        {open && (
          <div className="flex flex-wrap gap-2">
            <ButtonLink href={`/employees/import?project=${project.id}`}>Add many</ButtonLink>
            <ButtonLink href={`/employees/new?project=${project.id}`}>Add employee</ButtonLink>
          </div>
        )}
      </div>
      {leads && employees.length > 0 && (
        <p className="max-w-[75ch] text-muted-foreground">
          A tech lead keeps their own pages and also sees this project. View is read only. Edit lets them change it, but
          not their own attendance, report or record, who is archived, or who may join.
        </p>
      )}
      {employees.length > 0 ? (
        <EmployeeList key={String(archived)} caption={`People in ${project.name}`} employees={employees} register={register} leads={leads} showLeft={archived} />
      ) : archived ? (
        <EmptyState icon={Archive} text="No archived employees" />
      ) : all.length > 0 || !open ? (
        <EmptyState icon={Users} text="No active employees" />
      ) : (
        <EmptyState
          icon={Users}
          text="No employees yet"
          action={<ButtonLink href={`/employees/import?project=${project.id}`}>Add employees</ButtonLink>}
        />
      )}
    </>
  );
}
