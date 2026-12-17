"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/button";
import { Field, FormMessage } from "@/components/field";
import { saveMyName, type NameState } from "./actions";

export function NameForm({ name }: { name: string }) {
  const [state, action] = useActionState<NameState, FormData>(saveMyName, { values: { full_name: name } });
  return (
    <form action={action} className="space-y-4" noValidate>
      <Field
        name="full_name"
        label="Your name"
        hint="Admins see this name in lists and reports."
        required
        maxLength={120}
        autoComplete="name"
        defaultValue={state.values?.full_name}
        error={state.errors?.full_name?.[0]}
      />
      <SubmitButton variant="secondary" pendingLabel="Saving…">
        Save name
      </SubmitButton>
      <FormMessage saved={state.saved} message={state.message} />
    </form>
  );
}
