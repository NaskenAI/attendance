"use client";

import { useRouter } from "next/navigation";
import { useTransition, type ReactNode } from "react";
import { controlClass } from "@/components/field";

type Props = {
  projects: { id: string; name: string }[];
  selected?: string;
  /** The page to open with the chosen project, and parameters to keep. */
  path: string;
  /** Adds an "All projects" choice. */
  withAll?: boolean;
  keep?: Record<string, string | undefined>;
  /** Other filters, which wait while a new project loads. */
  children?: ReactNode;
};

export function ProjectPicker({ projects, selected, path, withAll, keep = {}, children }: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <>
      <div className="max-w-xl">
        <label htmlFor="project" className="font-medium">
          Project
        </label>
        <select
          id="project"
          value={selected ?? ""}
          disabled={pending}
          onChange={(event) => {
            const params = new URLSearchParams({ project: event.target.value });
            for (const [key, value] of Object.entries(keep)) if (value) params.set(key, value);
            startTransition(() => router.push(`${path}?${params}`));
          }}
          className={`mt-1 ${controlClass}`}
        >
          {!selected && (
            <option value="" disabled>
              Choose a project
            </option>
          )}
          {withAll && <option value="all">All projects</option>}
          {projects.map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      </div>
      {children && (
        <fieldset disabled={pending} className="min-w-0">
          {children}
        </fieldset>
      )}
    </>
  );
}
