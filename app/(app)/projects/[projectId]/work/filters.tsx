"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Field, SelectField } from "@/components/field";
import { FilterBar, type ActiveFilter } from "@/components/filter-bar";
import { Button } from "@/components/ui/button";
import { formatDay } from "@/lib/dates";

type Filter = { person?: string; state?: string; from?: string; to?: string };

/** Person and state apply at once; the period when Show is pressed. */
export function WorkFilters({ path, filter, people, states, count }: {
  path: string;
  /** How many items the history lists. */
  count: number;
  filter: Filter;
  people: { value: string; label: string }[];
  states: { value: string; label: string }[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [period, setPeriod] = useState({ from: filter.from ?? "", to: filter.to ?? "" });
  const show = (next: Filter) => {
    const params = new URLSearchParams(Object.entries({ ...filter, ...next }).filter((entry): entry is [string, string] => Boolean(entry[1])));
    startTransition(() => router.push(`${path}?${params}#history`, { scroll: false }));
  };
  const named = (options: { value: string; label: string }[], value?: string) => options.find((option) => option.value === value)?.label ?? value;
  const active = [
    filter.person && { key: "person", label: named(people, filter.person) ?? "", remove: () => show({ person: "" }) },
    filter.state && { key: "state", label: named(states, filter.state) ?? "", remove: () => show({ state: "" }) },
    filter.from && { key: "from", label: `From ${formatDay(filter.from)}`, remove: () => show({ from: "" }) },
    filter.to && { key: "to", label: `To ${formatDay(filter.to)}`, remove: () => show({ to: "" }) },
  ].filter((one): one is ActiveFilter => Boolean(one));
  return (
    <FilterBar count={count} active={active} disabled={pending}>
      <div className="w-full sm:w-56">
        <SelectField id="work-person" label="Person" value={filter.person ?? ""} disabled={pending} options={[{ value: "", label: "Everyone" }, ...people]} onValueChange={(person) => show({ person })} />
      </div>
      <div className="w-full sm:w-40">
        <SelectField help="Show only items in one state, such as open or done." id="work-state" label="State" value={filter.state ?? ""} disabled={pending} options={[{ value: "", label: "Any" }, ...states]} onValueChange={(state) => show({ state })} />
      </div>
      <div className="w-40">
        <Field name="from" id="work-from" label="From" type="date" value={period.from} onChange={(event) => setPeriod({ ...period, from: event.target.value })} />
      </div>
      <div className="w-40">
        <Field name="to" id="work-to" label="To" type="date" value={period.to} onChange={(event) => setPeriod({ ...period, to: event.target.value })} />
      </div>
      <Button variant="outline" disabled={pending} onClick={() => show(period)}>
        Show
      </Button>
    </FilterBar>
  );
}
