"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { buttonClass } from "@/components/button-styles";
import { controlClass } from "@/components/field";
import { periods, type Period, type PeriodChoice } from "@/lib/periods";

/** Opens a quick range as soon as it is chosen. Custom dates wait for "Show". */
type Props = {
  choice: PeriodChoice;
  /** The page to open with the chosen period, and its other parameters. */
  path: string;
  keep?: Record<string, string>;
};

export function PeriodPicker({ choice, path, keep = {} }: Props) {
  const router = useRouter();
  const [period, setPeriod] = useState<Period>(choice.period);

  return (
    // Without JavaScript the form still submits to the same address.
    <form action={path} className="max-w-xl space-y-3">
      {Object.entries(keep).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <div>
        <label htmlFor="period" className="font-medium">
          Period
        </label>
        <select
          id="period"
          name="period"
          value={period}
          onChange={(event) => {
            const next = event.target.value as Period;
            setPeriod(next);
            if (next !== "custom") {
              router.push(`${path}?${new URLSearchParams({ ...keep, period: next })}`);
            }
          }}
          className={`mt-1 ${controlClass}`}
        >
          {Object.entries(periods).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </div>
      {period === "custom" && (
        <div className="grid grid-cols-2 items-end gap-3">
          {(["from", "to"] as const).map((name) => (
            <div key={name} className="min-w-0">
              <label htmlFor={name} className="font-medium">
                {name === "from" ? "From" : "To"}
              </label>
              <input
                id={name}
                name={name}
                type="date"
                defaultValue={choice[name]}
                className={`mt-1 ${controlClass}`}
              />
            </div>
          ))}
          <button type="submit" className={buttonClass("primary")}>
            Show
          </button>
        </div>
      )}
    </form>
  );
}
