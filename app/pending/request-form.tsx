"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/button";
import { Field, FormMessage } from "@/components/field";
import { submitAccessRequest, type RequestState } from "./actions";

const fields = [
  { name: "full_name", label: "Full name", help: "Your full name, as the Owner knows you.", placeholder: "Priya Sharma", autoComplete: "name", maxLength: 120 },
  { name: "organisation", label: "Organisation", help: "The company or team you work for.", placeholder: "Example Labs", autoComplete: "organization", maxLength: 160 },
  { name: "request_reason", label: "Why do you need access?", help: "Which projects you run, so the Owner can approve you quickly.", autoComplete: "off", maxLength: 500 },
] as const;

export function RequestForm({ initial }: { initial: RequestState["values"] }) {
  const [state, action] = useActionState<RequestState, FormData>(submitAccessRequest, { values: initial });

  return (
    <form action={action} className="space-y-4" noValidate>
      {fields.map((field) => (
        <Field
          key={field.name}
          {...field}
          required
          multiline={field.name === "request_reason"}
          defaultValue={state.values?.[field.name] ?? ""}
          error={state.errors?.[field.name]?.[0]}
        />
      ))}
      <SubmitButton pendingLabel="Saving…">Save details</SubmitButton>
      <FormMessage state={state} />
    </form>
  );
}
