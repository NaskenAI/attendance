"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { FieldFrame, SelectField } from "@/components/field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { periods } from "@/lib/periods";

type Props = {
  choice: { period: string; from?: string; to?: string };
  /** The periods to choose from. "custom" asks for dates. */
  options?: Record<string, string>;
  /** The page to open with the chosen period, and its other parameters. */
  path: string;
  keep?: Record<string, string>;
};

/** Opens a quick range as soon as it is chosen. Custom dates wait for "Show". */
export function PeriodPicker({ choice, options = periods, path, keep = {} }: Props) {
  const router = useRouter();
  const [period, setPeriod] = useState(choice.period);

  return (
    <form action={path} className="flex flex-wrap items-end gap-3">
      {Object.entries(keep).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <div className="w-full sm:w-60">
        <SelectField help="The weeks or months the report covers."
          id="period"
          name="period"
          label="Period"
          value={period}
          options={Object.entries(options).map(([value, label]) => ({ value, label }))}
          onValueChange={(next) => {
            setPeriod(next);
            if (next !== "custom") router.push(`${path}?${new URLSearchParams({ ...keep, period: next })}`);
          }}
        />
      </div>
      {period === "custom" && (
        <>
          {(["from", "to"] as const).map((name) => (
            <div key={name} className="min-w-36 flex-1 sm:flex-none">
              <FieldFrame help={name === "from" ? "The first day the report covers." : "The last day the report covers."} id={name} label={name === "from" ? "From" : "To"}>
                <Input id={name} name={name} aria-describedby={`${name}-help`} type="date" defaultValue={choice[name]} />
              </FieldFrame>
            </div>
          ))}
          <Button type="submit" variant="outline">
            Show
          </Button>
        </>
      )}
    </form>
  );
}
