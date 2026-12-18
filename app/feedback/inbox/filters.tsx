"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Field, SelectField } from "@/components/field";
import { Button } from "@/components/ui/button";
import { impacts, kinds, statuses, type InboxFilter } from "@/lib/feedback";

/** Choices apply at once; the dates and the search when Show is pressed. */
export function InboxFilters({ filter, senders }: { filter: InboxFilter; senders: { id: string; name: string }[] }) {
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
  return (
    <div className="flex flex-wrap items-end gap-3">
      {choice("kind", "Type", Object.entries(kinds).map(([value, { label }]) => ({ value, label })), "Any")}
      {choice("status", "Status", Object.entries(statuses).map(([value, { label }]) => ({ value, label })), "Any")}
      {choice("impact", "Impact", Object.entries(impacts).map(([value, label]) => ({ value, label })), "Any")}
      {choice("sender", "Sender", senders.map(({ id, name }) => ({ value: id, label: name })), "Anyone")}
      <div className="w-40">
        <Field help="The first day to show." name="from" id="inbox-from" label="From" type="date" value={typed.from} onChange={(event) => setTyped({ ...typed, from: event.target.value })} />
      </div>
      <div className="w-40">
        <Field help="The last day to show." name="to" id="inbox-to" label="To" type="date" value={typed.to} onChange={(event) => setTyped({ ...typed, to: event.target.value })} />
      </div>
      <div className="w-full sm:w-56">
        <Field help="Find requests by words in their title or details." name="q" id="inbox-search" label="Search titles and details" type="search" maxLength={100} value={typed.q} onChange={(event) => setTyped({ ...typed, q: event.target.value })} />
      </div>
      <Button variant="outline" disabled={pending} onClick={() => show(typed)}>
        Show
      </Button>
    </div>
  );
}
