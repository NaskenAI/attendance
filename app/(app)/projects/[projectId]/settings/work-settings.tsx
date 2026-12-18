"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/button";
import { Field, FormMessage } from "@/components/field";
import { saveWorkDueDays, type WorkSettingsState } from "./actions";

export function WorkSettings({ projectId, days }: { projectId: string; days: number }) {
  const [state, action] = useActionState<WorkSettingsState, FormData>(saveWorkDueDays.bind(null, projectId), { values: { days: String(days) } });
  return (
    <section className="max-w-xl space-y-3 border-t pt-6">
      <h2 className="text-base font-medium">Work items</h2>
      <form action={action} className="space-y-4" noValidate>
        <Field help="How many working days a new work item gets before it's due. Overdue items go to managers."
          name="days"
          id="work-due-days"
          label="Default due date, in working days"
          type="number"
          inputMode="numeric"
          min={1}
          max={30}
          defaultValue={state.values?.days}
          error={state.errors?.days?.[0]}
          hint="Monday to Friday, in the project's timezone. Whoever asks can choose another date."
        />
        <FormMessage state={state} />
        <SubmitButton variant="outline" pendingLabel="Saving…">
          Save setting
        </SubmitButton>
      </form>
    </section>
  );
}
