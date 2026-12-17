"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/button";
import { Field, FormMessage } from "@/components/field";
import type { EmployeeFormState } from "./actions";

const fields = [
  { name: "full_name", label: "Full name", required: true, maxLength: 120 },
  { name: "employee_id", label: "Employee ID (optional)", maxLength: 40 },
  {
    name: "email",
    label: "Email (optional)",
    hint: "They can sign in with the Google account that has this email, and see only their own attendance.",
    type: "email",
    maxLength: 254,
  },
  { name: "start_date", label: "Start date", hint: "Meetings before this date never count as missed.", type: "date" },
  { name: "phone", label: "Phone (optional)", type: "tel", maxLength: 32 },
  { name: "notes", label: "Notes (optional)", multiline: true, maxLength: 1000 },
] as const;

type Props = {
  save: (previous: EmployeeFormState, formData: FormData) => Promise<EmployeeFormState>;
  submitLabel: string;
  /** For a tech lead, who cannot change the email that links a teammate's account. */
  lockEmail?: boolean;
  /** Shown under the start date of someone new. */
  isNew?: boolean;
  initial?: EmployeeFormState["values"];
};

export function EmployeeForm({ save, submitLabel, initial, isNew, lockEmail }: Props) {
  const [state, action] = useActionState(save, { values: initial });

  return (
    <form action={action} className="max-w-xl space-y-4" noValidate>
      {fields.map((field) => (
        <Field
          key={field.name}
          {...field}
          autoComplete="off"
          defaultValue={state.values?.[field.name] ?? ""}
          {...(lockEmail && field.name === "email"
            ? { readOnly: true, hint: "They have signed in with this email, so only a manager can change it." }
            : {})}
          {...(isNew && field.name === "start_date" ? { hint: `Blank means today. ${field.hint}` } : {})}
          error={state.errors?.[field.name]?.[0]}
        />
      ))}
      <SubmitButton pendingLabel="Saving…">{submitLabel}</SubmitButton>
      <FormMessage state={state} />
    </form>
  );
}
