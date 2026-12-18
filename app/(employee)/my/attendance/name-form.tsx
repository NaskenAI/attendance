"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/button";
import { Field, FormMessage } from "@/components/field";
import { saveMyName, type NameState } from "./actions";

export function NameForm({ name }: { name: string }) {
  const [state, action] = useActionState<NameState, FormData>(saveMyName, { values: { full_name: name } });
  return (
    <form action={action} className="space-y-4" noValidate>
      <Field help="Your name as you want it on reports. Your manager sees the change."
        name="full_name"
        label="Your name" placeholder="Priya Sharma"
        hint="Managers see this name in lists and reports."
        required
        maxLength={120}
        autoComplete="name"
        defaultValue={state.values?.full_name}
        error={state.errors?.full_name?.[0]}
      />
      <SubmitButton variant="outline" pendingLabel="Saving…">
        Save name
      </SubmitButton>
      <FormMessage state={state} />
    </form>
  );
}
