"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/button";
import { Field, FormMessage } from "@/components/field";
import { setRetention, type RetentionState } from "./actions";

/** How many years records of former employees are kept. Empty means for ever. */
export function RetentionForm({ years }: { years: number | null }) {
  const [state, action] = useActionState<RetentionState, FormData>(setRetention, { values: { years: years === null ? "" : String(years) } });
  return (
    <form action={action} className="space-y-4" noValidate>
      <Field help="How long to keep a former employee's details. Leave it empty to keep them until you erase them."
        name="years"
        id="retention-years"
        label="Years after the last working day (optional)"
        type="number"
        inputMode="numeric"
        min={1}
        max={50}
        defaultValue={state.values?.years}
        error={state.errors?.years?.[0]}
        hint="Leave it empty to keep everything. When the time is up, a daily job removes their personal details, as Erase personal details now does."
      />
      <FormMessage state={state} />
      <SubmitButton variant="outline" pendingLabel="Saving…">
        Save setting
      </SubmitButton>
    </form>
  );
}
