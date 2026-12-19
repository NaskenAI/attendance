"use client";

import { SlidersHorizontal, X } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

/** Past this many items the filters show in a row; below it they wait behind a button. */
export const INLINE_FILTERS = 25;

export type ActiveFilter = { key: string; label: string; remove: () => void };

type Props = {
  /** The search box, which always shows. */
  search?: ReactNode;
  /** How many items the list has, which decides where the other filters go. */
  count: number;
  /** The filters in use, each shown as a chip that removes it. */
  active: ActiveFilter[];
  disabled?: boolean;
  /** The other filters. */
  children: ReactNode;
};

/** Search, then a "Filters" button with the rest, or the rest in a row for a long list. Filters in use show as chips. */
export function FilterBar({ search, count, active, disabled, children }: Props) {
  const inline = count > INLINE_FILTERS;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-end gap-3">
        {search}
        {inline ? (
          children
        ) : (
          <Popover>
            <PopoverTrigger asChild>
              <Button variant="outline" disabled={disabled}>
                <SlidersHorizontal aria-hidden="true" />
                Filters
                {active.length > 0 && <span className="sr-only">, {active.length} in use</span>}
              </Button>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-auto max-w-[min(32rem,calc(100vw-1rem))]">
              <div className="flex flex-wrap items-end gap-3">{children}</div>
            </PopoverContent>
          </Popover>
        )}
      </div>
      {active.length > 0 && (
        <ul aria-label="Filters in use" className="flex flex-wrap gap-2">
          {active.map(({ key, label, remove }) => (
            <li key={key}>
              <button
                type="button"
                disabled={disabled}
                onClick={remove}
                aria-label={`Remove filter ${label}`}
                className="inline-flex min-h-7 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-xs hover:bg-muted pointer-coarse:min-h-11"
              >
                {label}
                <X aria-hidden="true" className="size-3" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
