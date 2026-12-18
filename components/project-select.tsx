import { SelectField } from "@/components/field";

type Props = { id: string; projects: { id: string; name: string }[]; defaultValue?: string; error?: string };

/** A required "Project" field. */
export function ProjectSelect({ id, projects, defaultValue, error }: Props) {
  return (
    <SelectField help="The project this belongs to."
      id={id}
      name="project_id"
      label="Project"
      placeholder="Choose a project"
      options={projects.map((project) => ({ value: project.id, label: project.name }))}
      // A project that has since been archived is not in the list.
      defaultValue={projects.some((project) => project.id === defaultValue) ? defaultValue : ""}
      error={error}
    />
  );
}
