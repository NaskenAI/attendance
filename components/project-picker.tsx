"use client";

import { useRouter } from "next/navigation";
import { useTransition, type ReactNode } from "react";
import { SelectField } from "@/components/field";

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
    <div className="flex flex-wrap items-end gap-3">
      <div className="w-full sm:w-60">
        <SelectField help="The project to show."
          id="project"
          label="Project"
          value={selected ?? ""}
          placeholder="Choose a project"
          disabled={pending}
          options={[
            ...(withAll ? [{ value: "all", label: "All projects" }] : []),
            ...projects.map(({ id, name }) => ({ value: id, label: name })),
          ]}
          onValueChange={(project) => {
            const params = new URLSearchParams({ project });
            for (const [key, value] of Object.entries(keep)) if (value) params.set(key, value);
            startTransition(() => router.push(`${path}?${params}`));
          }}
        />
      </div>
      {children && (
        <fieldset disabled={pending} className="min-w-0 max-sm:w-full">
          {children}
        </fieldset>
      )}
    </div>
  );
}
