import { ShieldCheck } from "lucide-react";
import type { Metadata } from "next";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { NoProjects } from "@/components/no-projects";
import { PageHeader } from "@/components/page-header";
import { Person } from "@/components/person";
import { listAccess } from "@/lib/access-data";
import { requireSuperAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { AccessSelect, ManageAll } from "../access-select";
import { AdminTabs } from "../admin-tabs";
import { accessHelp } from "@/lib/access-levels";

export const metadata: Metadata = { title: "Project access" };

export default async function ProjectAccessPage() {
  const { role } = await requireSuperAdmin();
  const supabase = await createClient();
  const [people, projects] = await Promise.all([
    listAccess(),
    supabase.from("projects").select("id, name").eq("archived", false).order("name"),
  ]);
  if (projects.error) throw new Error("Could not load projects", { cause: projects.error });

  return (
    <>
      <PageHeader
        title="Project access"
        crumbs={[{ href: "/managers", label: "Managers" }]}
        description="Managers see only the projects you give them. View is read only. Edit lets them change everything except access and archiving. A tech lead is an employee, so they can have only the project they are on. Choose them on its People tab."
      />
      <AdminTabs current="access" />
      {projects.data.length === 0 ? (
        <NoProjects role={role} />
      ) : people.length === 0 ? (
        <EmptyState icon={ShieldCheck} text="No managers yet. Approve a request first." />
      ) : (
        <DataTable
          caption="Project access"
          wide
          columns={[
            { label: "Person", sort: "asc" },
            ...projects.data.map(({ id, name }) => ({ key: id, label: name, help: accessHelp })),
            { label: "Shortcut", hideLabel: true, wide: true },
          ]}
          rows={people.map((person) => ({
            key: person.id,
            values: [person.name],
            cells: [
              <Person key="name" name={person.name}>
                <span className="font-medium">{person.name}</span>
                {person.name !== person.email && <span className="block text-xs text-muted-foreground">{person.email}</span>}
                {person.leads && <span className="block text-xs text-muted-foreground">Tech lead</span>}
              </Person>,
              ...projects.data.map((project) =>
                person.leads && person.leads !== project.id ? (
                  <span key={project.id} className="text-muted-foreground">
                    None
                  </span>
                ) : (
                  <AccessSelect
                    key={project.id}
                    profileId={person.id}
                    projectId={project.id}
                    level={person.levelIn(project.id)}
                    label={`${person.name}, ${project.name}`}
                  />
                ),
              ),
              person.leads ? null : <ManageAll key="all" profileId={person.id} name={person.name} />,
            ],
          }))}
        />
      )}
    </>
  );
}
