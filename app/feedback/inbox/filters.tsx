"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Field, SelectField } from "@/components/field";
import { FilterBar, type ActiveFilter } from "@/components/filter-bar";
import { Button } from "@/components/ui/button";
import { formatDay } from "@/lib/dates";
import { impacts, kinds, statuses, type InboxFilter } from "@/lib/feedback";

/** Choices apply at once; the dates when Show is pressed, and the search when Search is. */
export function InboxFilters({ filter, senders, count }: { filter: InboxFilter; senders: { id: string; name: string }[]; count: number }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [typed, setTyped] = useState({ from: filter.from ?? "", to: filter.to ?? "", q: filter.q ?? "" });
  const show = (next: Partial<InboxFilter>) => {
    const params = new URLSearchParams(Object.entries({ ...filter, ...next }).filter((entry): entry is [string, string] => Boolean(entry[1])));
    startTransition(() => router.push(`/feedback/inbox?${params}`, { scroll: false }));
  };
  const choice = (id: keyof InboxFilter, label: string, options: { value: string; label: string }[], all: string) => (
    <div className="w-full sm:w-44">
      <SelectField id={`inbox-${id}`} label={label} help={`Show only requests with this ${label.toLowerCase()}.`} value={filter[id] ?? ""} disabled={pending} options={[{ value: "", label: all }, ...options]} onValueChange={(value) => show({ [id]: value })} />
    </div>
  );
  const named = (options: Record<string, string | { label: string }>, value?: string) => {
    const found = value ? options[value] : undefined;
    return typeof found === "string" ? found : (found?.label ?? value ?? "");
  };
  const active = [
    filter.kind && { key: "kind", label: named(kinds, filter.kind), remove: () => show({ kind: undefined }) },
    filter.status && { key: "status", label: named(statuses, filter.status), remove: () => show({ status: undefined }) },
    filter.impact && { key: "impact", label: named(impacts, filter.impact), remove: () => show({ impact: undefined }) },
    filter.sender && { key: "sender", label: senders.find(({ id }) => id === filter.sender)?.name ?? "Sender", remove: () => show({ sender: "" }) },
    filter.from && { key: "from", label: `From ${formatDay(filter.from)}`, remove: () => show({ from: "" }) },
    filter.to && { key: "to", label: `To ${formatDay(filter.to)}`, remove: () => show({ to: "" }) },
    filter.q && { key: "q", label: `“${filter.q}”`, remove: () => show({ q: "" }) },
  ].filter((one): one is ActiveFilter => Boolean(one));
  const search = (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        show({ q: typed.q });
      }}
    >
      <div className="w-full sm:w-64">
        <Field name="q" id="inbox-search" label="Search titles and details" type="search" maxLength={100} value={typed.q} onChange={(event) => setTyped({ ...typed, q: event.target.value })} />
      </div>
      <Button type="submit" variant="outline" disabled={pending}>
        Search
      </Button>
    </form>
  );
  return (
    <FilterBar search={search} count={count} active={active} disabled={pending}>
      {choice("kind", "Type", Object.entries(kinds).map(([value, { label }]) => ({ value, label })), "Any")}
      {choice("status", "Status", Object.entries(statuses).map(([value, { label }]) => ({ value, label })), "Any")}
      {choice("impact", "Impact", Object.entries(impacts).map(([value, label]) => ({ value, label })), "Any")}
      {choice("sender", "Sender", senders.map(({ id, name }) => ({ value: id, label: name })), "Anyone")}
      <div className="w-40">
        <Field name="from" id="inbox-from" label="From" type="date" value={typed.from} onChange={(event) => setTyped({ ...typed, from: event.target.value })} />
      </div>
      <div className="w-40">
        <Field name="to" id="inbox-to" label="To" type="date" value={typed.to} onChange={(event) => setTyped({ ...typed, to: event.target.value })} />
      </div>
      <Button variant="outline" disabled={pending} onClick={() => show({ from: typed.from, to: typed.to })}>
        Show
      </Button>
    </FilterBar>
  );
}
