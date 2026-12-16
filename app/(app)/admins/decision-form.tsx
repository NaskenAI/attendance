"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/button";
import { decideAccess, type DecisionState } from "./actions";

const decisions = {
  approve: { label: "Approve", variant: "primary", confirm: null },
  reject: { label: "Reject", variant: "danger", confirm: "Reject this request from" },
  revoke: { label: "Revoke", variant: "danger", confirm: "Remove admin access for" },
  restore: { label: "Restore", variant: "primary", confirm: null },
} as const;

export type Decision = keyof typeof decisions;

export function DecisionForm({ id, email, options }: { id: string; email: string; options: Decision[] }) {
  const [state, action] = useActionState<DecisionState, FormData>(decideAccess, {});
  return (
    <form action={action}>
      <input type="hidden" name="id" value={id} />
      <div className="flex flex-wrap gap-3">
        {options.map((decision) => {
          const { label, variant, confirm } = decisions[decision];
          return (
            <SubmitButton
              key={decision}
              name="decision"
              value={decision}
              variant={variant}
              aria-label={`${label} ${email}`}
              onClick={(event) => {
                if (confirm && !window.confirm(`${confirm} ${email}?`)) event.preventDefault();
              }}
            >
              {label}
            </SubmitButton>
          );
        })}
      </div>
      <p aria-live="polite" className="text-sm text-danger">
        {state.error}
      </p>
    </form>
  );
}
