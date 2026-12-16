"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/button";
import { submitAccessRequest, type RequestState } from "./actions";

const fields = [
  { name: "full_name", label: "Full name", autoComplete: "name", maxLength: 120 },
  { name: "organisation", label: "Organisation", autoComplete: "organization", maxLength: 160 },
  { name: "request_reason", label: "Why do you need access?", autoComplete: "off", maxLength: 500 },
] as const;

export function RequestForm({ initial }: { initial: RequestState["values"] }) {
  const [state, action] = useActionState<RequestState, FormData>(submitAccessRequest, { values: initial });

  return (
    <form action={action} className="space-y-4" noValidate>
      {fields.map(({ name, label, ...input }) => {
        const error = state.errors?.[name]?.[0];
        const shared = {
          ...input,
          id: name,
          name,
          required: true,
          defaultValue: state.values?.[name] ?? "",
          "aria-invalid": Boolean(error),
          "aria-describedby": error ? `${name}-error` : undefined,
          className: "mt-1 block min-h-11 w-full rounded-lg border border-line bg-surface px-3 py-2",
        };
        return (
          <div key={name}>
            <label htmlFor={name} className="font-medium">
              {label}
            </label>
            {name === "request_reason" ? <textarea rows={3} {...shared} /> : <input type="text" {...shared} />}
            {error && (
              <p id={`${name}-error`} className="mt-1 text-sm text-danger">
                {error}
              </p>
            )}
          </div>
        );
      })}
      <SubmitButton pendingLabel="Saving…">Save details</SubmitButton>
      <p aria-live="polite" className={state.saved ? "font-medium" : "font-medium text-danger"}>
        {state.saved ? "✓ Details saved." : state.message}
      </p>
    </form>
  );
}
