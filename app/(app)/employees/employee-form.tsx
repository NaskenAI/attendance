"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/button";
import { CopyInstructions } from "@/components/copy-instructions";
import { Field, FormMessage } from "@/components/field";
import type { EmployeeFormState } from "./actions";

const fields = [
  { name: "full_name", label: "Full name", help: "Enter the person's full name as you want it on reports and letters.", placeholder: "Priya Sharma", required: true, maxLength: 120 },
  { name: "employee_id", label: "Employee ID (optional)", help: "Optional. Your company's ID for this person, if you use one.", placeholder: "1024", maxLength: 40 },
  {
    name: "email",
    label: "Email (optional)",
    help: "The Google account they'll sign in with. They see only their own attendance.",
    placeholder: "priya@example.com",
    hint: "They can sign in with the Google account that has this email, and see only their own attendance.",
    type: "email",
    maxLength: 254,
  },
  { name: "start_date", label: "Start date", help: "Their first day on this project. Earlier meetings never count against them.", hint: "Meetings before this date never count as missed.", type: "date" },
  { name: "phone", label: "Phone (optional)", help: "Optional. A number to reach them on. Only managers see it.", placeholder: "+91 98765 43210", type: "tel", maxLength: 32 },
  { name: "notes", label: "Notes (optional)", help: "Optional. Anything managers should know. The person never sees it.", multiline: true, maxLength: 1000 },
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
      {state.signIn && (
        <div className="space-y-2 border-y py-3" role="status">
          <p>
            {state.signIn.emailed
              ? `We emailed ${state.signIn.name} how to sign in.`
              : `${state.signIn.name} can sign in now. Send them these instructions:`}
          </p>
          {!state.signIn.emailed && <p className="text-sm text-muted-foreground select-all">{state.signIn.instructions}</p>}
          <div className="flex flex-wrap gap-2">
            <CopyInstructions text={state.signIn.instructions} label="Copy sign-in instructions" />
          </div>
        </div>
      )}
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
