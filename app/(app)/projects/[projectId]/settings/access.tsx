import { AccessSelect } from "@/app/(app)/managers/access-select";
import { DataTable } from "@/components/data-table";
import { Person } from "@/components/person";
import { listAccess } from "@/lib/access-data";
import { accessHelp } from "@/lib/access-levels";

/** Who can see or change this project. For the super admin only. */
export async function ProjectAccess({ projectId, name }: { projectId: string; name: string }) {
  const people = await listAccess(projectId);
  return (
    <section className="max-w-xl space-y-3 border-t pt-6">
      <h2 className="text-base font-medium">Access</h2>
      <p className="text-muted-foreground">
        {people.length === 0
          ? "Nobody else has access. You can always do everything."
          : "View is read only. Edit lets someone change everything in the project except access and archiving. Choose tech leads in the list above. You can always do everything."}
      </p>
      {people.length > 0 && (
        <DataTable
          caption="Access to this project"
          columns={[{ label: "Person" }, { label: "Access", help: accessHelp }]}
          rows={people.map((person) => ({
            key: person.id,
            cells: [
              <Person key="name" name={person.name}>
                <span className="font-medium">{person.name}</span>
                {person.name !== person.email && <span className="block text-xs text-muted-foreground">{person.email}</span>}
                {person.leads && <span className="block text-xs text-muted-foreground">Tech lead</span>}
              </Person>,
              <AccessSelect
                key="level"
                profileId={person.id}
                projectId={projectId}
                level={person.levelIn(projectId)}
                label={`${person.name}, ${name}`}
              />,
            ],
          }))}
        />
      )}
    </section>
  );
}
