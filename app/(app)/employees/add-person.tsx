"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { SelectField } from "@/components/field";
import { FormDialog } from "@/components/form-dialog";
import { Button } from "@/components/ui/button";

/** Adds someone from People: first the project, then the same form as in the project's People tab. */
export function AddPerson({ projects }: { projects: { id: string; name: string }[] }) {
  const router = useRouter();
  const [project, setProject] = useState(projects.length === 1 ? projects[0].id : "");
  const open = (page: "new" | "import") => router.push(`/employees/${page}?project=${encodeURIComponent(project)}`);
  return (
    <FormDialog trigger={<Button>Add person</Button>} title="Add person" description="Choose their project first. You can add one person or paste a list.">
      {() => (
        <div className="space-y-4">
          <SelectField
            help="The project they join."
            id="add-person-project"
            label="Project"
            placeholder="Choose a project"
            options={projects.map(({ id, name }) => ({ value: id, label: name }))}
            value={project}
            onValueChange={setProject}
          />
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="outline" disabled={!project} onClick={() => open("import")}>
              Add many
            </Button>
            <Button disabled={!project} onClick={() => open("new")}>
              Add one
            </Button>
          </div>
        </div>
      )}
    </FormDialog>
  );
}
