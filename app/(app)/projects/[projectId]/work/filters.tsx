"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Field, SelectField } from "@/components/field";
import { Button } from "@/components/ui/button";

type Filter = { person?: string; state?: string; from?: string; to?: string };

/** Person and state apply at once; the period when Show is pressed. */
export function WorkFilters({ path, filter, people, states }: {
  path: string;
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
  return (
    <div className="flex flex-wrap items-end gap-3">
      <div className="w-full sm:w-56">
        <SelectField help="Show only items that involve one person." id="work-person" label="Person" value={filter.person ?? ""} disabled={pending} options={[{ value: "", label: "Everyone" }, ...people]} onValueChange={(person) => show({ person })} />
      </div>
      <div className="w-full sm:w-40">
        <SelectField help="Show only items in one state, such as open or done." id="work-state" label="State" value={filter.state ?? ""} disabled={pending} options={[{ value: "", label: "Any" }, ...states]} onValueChange={(state) => show({ state })} />
      </div>
      <div className="w-40">
        <Field help="The first day to show." name="from" id="work-from" label="From" type="date" value={period.from} onChange={(event) => setPeriod({ ...period, from: event.target.value })} />
      </div>
      <div className="w-40">
        <Field help="The last day to show." name="to" id="work-to" label="To" type="date" value={period.to} onChange={(event) => setPeriod({ ...period, to: event.target.value })} />
      </div>
      <Button variant="outline" disabled={pending} onClick={() => show(period)}>
        Show
      </Button>
    </div>
  );
}
