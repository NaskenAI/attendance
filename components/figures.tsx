import type { ReactNode } from "react";

export type Figure = { label: string; value: ReactNode; /** A few words under the value. */ note?: string };

/** Main numbers side by side, or as a list on phones. */
export function Figures({ figures }: { figures: Figure[] }) {
  return (
    // The outlines fill the gaps, so any number of figures gets lines between them and an unfinished row stays plain.
    <dl className="grid gap-px overflow-hidden rounded-lg border bg-card sm:grid-cols-2 lg:grid-cols-4">
      {figures.map(({ label, value, note }) => (
        <div key={label} className="flex items-baseline justify-between gap-4 px-4 py-3 outline outline-row-line sm:block">
          <dt className="text-xs text-muted-foreground">{label}</dt>
          <dd className="text-right font-medium sm:text-left">
            {value}
            {note && <span className="block text-xs font-normal text-muted-foreground">{note}</span>}
          </dd>
        </div>
      ))}
    </dl>
  );
}
