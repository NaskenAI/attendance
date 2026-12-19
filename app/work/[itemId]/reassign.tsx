"use client";

import { useState } from "react";
import { SelectField } from "@/components/field";
import { ChangeItem } from "../forms";

/** Choose who first; the dialog then asks for an optional note. */
export function Reassign({ id, people }: { id: string; people: { id: string; name: string }[] }) {
  const [assignee, setAssignee] = useState("");
  if (people.length === 0) return null;
  return (
    <div className="flex flex-wrap items-end gap-2">
      <div className="w-56">
        <SelectField help="The person who should do it now. It waits on them in their work." id="reassign-to" label="Reassign to" placeholder="Choose someone" options={people.map(({ id: value, name }) => ({ value, label: name }))} value={assignee} onValueChange={setAssignee} />
      </div>
      {assignee && (
        <ChangeItem
          id={id}
          change={{ kind: "reassign", assignee }}
          label="Reassign"
          title={`Give this to ${people.find(({ id: person }) => person === assignee)?.name}?`}
          note={{ label: "Note (optional)" }}
          done="Reassigned"
        />
      )}
    </div>
  );
}
