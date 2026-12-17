import { ShieldCheck } from "lucide-react";
import type { Metadata } from "next";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { NoProjects } from "@/components/no-projects";
import { PageHeader } from "@/components/page-header";
import { Person } from "@/components/person";
import { listAdminAccess } from "@/lib/access-data";
import { requireSuperAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { AccessSelect, ManageAll } from "../access-select";
import { AdminTabs } from "../admin-tabs";

export const metadata: Metadata = { title: "Project access" };

export default async function ProjectAccessPage() {
  const { role } = await requireSuperAdmin();
  const supabase = await createClient();
  const [admins, projects] = await Promise.all([
    listAdminAccess(),
    supabase.from("projects").select("id, name").eq("archived", false).order("name"),
  ]);
  if (projects.error) throw new Error("Could not load projects", { cause: projects.error });

  return (
    <>
      <PageHeader
        title="Project access"
        crumbs={[{ href: "/admins", label: "Admins" }]}
        description="Admins see only the projects you give them. View is read only. Manage lets them change everything except access and archiving."
      />
      <AdminTabs current="access" />
      {projects.data.length === 0 ? (
        <NoProjects role={role} />
      ) : admins.length === 0 ? (
        <EmptyState icon={ShieldCheck} text="No admins yet. Approve a request first." />
      ) : (
        <DataTable
          caption="Project access"
          wide
          columns={[
            { label: "Admin", sort: "asc" },
            ...projects.data.map(({ id, name }) => ({ key: id, label: name })),
            { label: "Shortcut", hideLabel: true, wide: true },
          ]}
          rows={admins.map((admin) => ({
            key: admin.id,
            values: [admin.name],
            cells: [
              <Person key="name" name={admin.name}>
                <span className="font-medium">{admin.name}</span>
                {admin.name !== admin.email && <span className="block text-xs text-muted-foreground">{admin.email}</span>}
              </Person>,
              ...projects.data.map((project) => (
                <AccessSelect
                  key={project.id}
                  profileId={admin.id}
                  projectId={project.id}
                  level={admin.levelIn(project.id)}
                  label={`${admin.name}, ${project.name}`}
                />
              )),
              <ManageAll key="all" profileId={admin.id} name={admin.name} />,
            ],
          }))}
        />
      )}
    </>
  );
}
