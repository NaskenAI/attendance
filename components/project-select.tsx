import { controlClass } from "@/components/field";

type Props = { id: string; projects: { id: string; name: string }[]; defaultValue?: string; error?: string };

/** A required "Project" field. The key redraws it after React resets its form. */
export function ProjectSelect({ id, projects, defaultValue = "", error }: Props) {
  return (
    <div>
      <label htmlFor={id} className="font-medium">
        Project
      </label>
      <select
        key={defaultValue}
        id={id}
        name="project_id"
        required
        defaultValue={projects.some((project) => project.id === defaultValue) ? defaultValue : ""}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${id}-error` : undefined}
        className={`mt-1 ${controlClass}`}
      >
        <option value="">Choose a project</option>
        {projects.map((project) => (
          <option key={project.id} value={project.id}>
            {project.name}
          </option>
        ))}
      </select>
      {error && (
        <p id={`${id}-error`} className="mt-1 text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
