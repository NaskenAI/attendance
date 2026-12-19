"use client";

import { useRouter } from "next/navigation";
import { SelectField } from "@/components/field";
import { withParams } from "@/lib/addresses";
import { kinds, ME, type TimelineChoice } from "@/lib/timeline";

type Named = { id: string; name: string };

/** Each list opens the page again with that filter. A filter that matches nothing today stays in its list. */
export function Filters({ choice, projects, people, base = "/calendar" }: { choice: TimelineChoice; projects: Named[]; people: Named[]; base?: string }) {
  const router = useRouter();
  const keep = (list: { value: string; label: string }[], value: string | undefined, label: string) =>
    value && !list.some((option) => option.value === value) ? [...list, { value, label }] : list;
  const asOptions = (list: Named[]) => list.map(({ id, name }) => ({ value: id, label: name }));
  const filters = [
    { key: "project", label: "Project", help: "Show only one project.", all: "All projects", options: keep(asOptions(projects), choice.project, "Nothing in this range") },
    { key: "person", label: "Person", help: "Show only one person, or just you.", all: "Everyone", options: keep([{ value: ME, label: "Me" }, ...asOptions(people)], choice.person, "Nothing in this range") },
    { key: "kind", label: "Kind", help: "Show only one kind of thing, such as meetings or to-dos.", all: "Everything", options: Object.entries(kinds).map(([value, label]) => ({ value, label })) },
  ] as const;
  return (
    <div className="grid grid-cols-1 gap-3 min-[360px]:grid-cols-2 sm:flex">
      {filters.map(({ key, label, help, all, options }) => (
        <div key={key} className="min-w-0 sm:w-52">
          <SelectField
            id={`filter-${key}`}
            label={label}
            help={help}
            value={choice[key] ?? ""}
            options={[{ value: "", label: all }, ...options]}
            onValueChange={(value) => router.push(withParams(base, { ...choice, view: "team", [key]: value || undefined }))}
          />
        </div>
      ))}
    </div>
  );
}
