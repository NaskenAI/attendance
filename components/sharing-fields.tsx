"use client";

import { useState } from "react";
import { SelectField } from "@/components/field";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { sharingLevels, type Sharing } from "@/lib/sharing";

export type SharingProps = {
  people: { id: string; name: string }[];
  /** Only employees have one project, and so a team. */
  hasTeam: boolean;
  /** For one entry: the setting it follows when it has none of its own. */
  follows?: Sharing;
  initial: { sharing: Sharing | ""; people: string[] };
  error?: string;
};

/** Who can see something: one choice, and a list to tick when it is "Chosen people". */
export function SharingFields({ people, hasTeam, follows, initial, error }: SharingProps) {
  const [sharing, setSharing] = useState<string>(initial.sharing);
  const [chosen, setChosen] = useState(() => new Set(initial.people));
  const [search, setSearch] = useState("");
  const levels = Object.entries(sharingLevels).filter(([level]) => level !== "team" || hasTeam || initial.sharing === "team");
  const toggle = (id: string) => {
    const next = new Set(chosen);
    if (!next.delete(id)) next.add(id);
    setChosen(next);
  };
  const shown = people.filter(({ name }) => name.toLowerCase().includes(search.trim().toLowerCase()));
  return (
    <div className="space-y-3">
      <SelectField
        id="sharing"
        name="sharing"
        label="Who can see it"
        value={sharing}
        onValueChange={setSharing}
        options={[
          ...(follows ? [{ value: "", label: `My usual setting: ${sharingLevels[follows].toLowerCase()}` }] : []),
          ...levels.map(([value, label]) => ({ value, label })),
        ]}
      />
      {sharing === "people" && (
        <fieldset className="space-y-2">
          <legend className="mb-1 font-medium">People</legend>
          {[...chosen].map((id) => (
            <input key={id} type="hidden" name="people" value={id} />
          ))}
          {people.length > 8 && <Input aria-label="Find a person" placeholder="Find a person" value={search} onChange={({ target }) => setSearch(target.value)} />}
          <ul className="max-h-60 divide-y divide-row-line overflow-y-auto rounded-lg border bg-card">
            {shown.map(({ id, name }) => (
              <li key={id}>
                <label className="flex min-h-9 cursor-pointer items-center gap-3 px-3 py-1 hover:bg-muted pointer-coarse:min-h-11">
                  <Checkbox checked={chosen.has(id)} onClick={() => toggle(id)} />
                  <span className="min-w-0 break-words">{name}</span>
                </label>
              </li>
            ))}
            {shown.length === 0 && <li className="px-3 py-2 text-muted-foreground">No one has this name</li>}
          </ul>
          <p className={error ? "text-xs text-destructive" : "text-xs text-muted-foreground"}>{error ?? `${chosen.size} chosen. They lose access when they leave.`}</p>
        </fieldset>
      )}
    </div>
  );
}
