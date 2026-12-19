"use client";

import { useState } from "react";
import { HelpTip } from "@/components/help-tip";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { accessHelp, accessLevels, type AccessChoice } from "@/lib/access-levels";

type Props = {
  projects: { id: string; name: string }[];
  /** What is chosen already, by project. Anything missing is None. */
  initial?: Record<string, "view" | "manage">;
  /** To tell apart the same list in two dialogs. */
  idPrefix: string;
};

/** A choice of None, View or Edit for each open project. Each is sent with the form as access:<project id>. */
export function InviteAccess({ projects, initial = {}, idPrefix }: Props) {
  const [chosen, setChosen] = useState<Record<string, AccessChoice>>(initial);
  if (projects.length === 0) return <p className="text-sm text-muted-foreground">There are no open projects to give yet.</p>;
  return (
    <fieldset className="space-y-2">
      <legend className="flex items-center gap-1 text-sm font-medium">
        Project access <HelpTip id={`${idPrefix}-access-help`} label="Project access" text={accessHelp} />
      </legend>
      <ul className="max-h-64 divide-y divide-row-line overflow-y-auto border-y">
        {projects.map(({ id, name }) => {
          const level = chosen[id] ?? "none";
          return (
            <li key={id} className="flex items-center justify-between gap-3 py-1.5">
              <label htmlFor={`${idPrefix}-${id}`} className="min-w-0 break-words text-sm">
                {name}
              </label>
              {level !== "none" && <input type="hidden" name={`access:${id}`} value={level} />}
              <Select value={level} onValueChange={(next) => setChosen({ ...chosen, [id]: next as AccessChoice })}>
                <SelectTrigger id={`${idPrefix}-${id}`} className="w-28 shrink-0" aria-describedby={`${idPrefix}-access-help`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(accessLevels).map(([value, label]) => (
                    <SelectItem key={value} value={value}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </li>
          );
        })}
      </ul>
    </fieldset>
  );
}
