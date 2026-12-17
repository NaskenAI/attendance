import { AccessSelect } from "@/app/(app)/admins/access-select";
import { DataTable } from "@/components/data-table";
import { Person } from "@/components/person";
import { listAdminAccess } from "@/lib/access-data";

/** Who can see or change this project. For the super admin only. */
export async function ProjectAccess({ projectId, name }: { projectId: string; name: string }) {
  const admins = await listAdminAccess(projectId);
  return (
    <section className="max-w-xl space-y-3 border-t pt-6">
      <h2 className="text-base font-medium">Access</h2>
      <p className="text-muted-foreground">
        {admins.length === 0
          ? "There are no other admins. You can always do everything."
          : "View is read only. Manage lets an admin change everything here except access and archiving. You can always do everything."}
      </p>
      {admins.length > 0 && (
        <DataTable
          caption="Access to this project"
          columns={[{ label: "Admin" }, { label: "Access" }]}
          rows={admins.map((admin) => ({
            key: admin.id,
            cells: [
              <Person key="name" name={admin.name}>
                <span className="font-medium">{admin.name}</span>
                {admin.name !== admin.email && <span className="block text-xs text-muted-foreground">{admin.email}</span>}
              </Person>,
              <AccessSelect
                key="level"
                profileId={admin.id}
                projectId={projectId}
                level={admin.levelIn(projectId)}
                label={`${admin.name}, ${name}`}
              />,
            ],
          }))}
        />
      )}
    </section>
  );
}
