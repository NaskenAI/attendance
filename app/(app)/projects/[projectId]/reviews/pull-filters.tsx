"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { SelectField } from "@/components/field";

type Props = {
  path: string;
  /** The period, which stays as it is. */
  keep: Record<string, string>;
  person?: string;
  state?: string;
  people: { value: string; label: string }[];
  states: { value: string; label: string }[];
};

/** Filters the list as soon as something is chosen, without moving the page. */
export function PullFilters({ path, keep, person = "", state = "", people, states }: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const show = (next: { person: string; state: string }) => {
    const params = new URLSearchParams(keep);
    for (const [name, value] of Object.entries(next)) if (value) params.set(name, value);
    startTransition(() => router.push(`${path}?${params}`, { scroll: false }));
  };
  return (
    <div className="flex flex-wrap items-end gap-3">
      <div className="w-full sm:w-60">
        <SelectField help="Show only one person's pull requests."
          id="person"
          label="Person"
          value={person}
          disabled={pending}
          options={[{ value: "", label: "Everyone" }, ...people]}
          onValueChange={(value) => show({ person: value, state })}
        />
      </div>
      <div className="w-full sm:w-40">
        <SelectField help="Show only open, merged or closed pull requests."
          id="state"
          label="State"
          value={state}
          disabled={pending}
          options={[{ value: "", label: "Any" }, ...states]}
          onValueChange={(value) => show({ person, state: value })}
        />
      </div>
    </div>
  );
}
