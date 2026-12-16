"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/button";
import { Field, FormMessage } from "@/components/field";
import type { StudentFormState } from "./actions";

const fields = [
  { name: "full_name", label: "Full name", required: true, maxLength: 120 },
  { name: "roll_number", label: "Roll number (optional)", maxLength: 40 },
  { name: "email", label: "Email (optional)", type: "email", maxLength: 254 },
  { name: "phone", label: "Phone (optional)", type: "tel", maxLength: 32 },
  { name: "notes", label: "Notes (optional)", multiline: true, maxLength: 1000 },
] as const;

type Props = {
  save: (previous: StudentFormState, formData: FormData) => Promise<StudentFormState>;
  submitLabel: string;
  initial?: StudentFormState["values"];
};

export function StudentForm({ save, submitLabel, initial }: Props) {
  const [state, action] = useActionState(save, { values: initial });

  return (
    <form action={action} className="max-w-xl space-y-4" noValidate>
      {fields.map((field) => (
        <Field
          key={field.name}
          {...field}
          autoComplete="off"
          defaultValue={state.values?.[field.name] ?? ""}
          error={state.errors?.[field.name]?.[0]}
        />
      ))}
      <SubmitButton pendingLabel="Saving…">{submitLabel}</SubmitButton>
      <FormMessage saved={state.saved} message={state.message} />
    </form>
  );
}
