"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/button";
import { changeStatus } from "../actions";

type Props = { id: string; change: Parameters<typeof changeStatus>[1]; label: string };

export function StatusButton({ id, change, label }: Props) {
  const [state, action] = useActionState(changeStatus.bind(null, id, change), {});
  return (
    <form action={action}>
      <SubmitButton variant="secondary" pendingLabel="Saving…">
        {label}
      </SubmitButton>
      <p aria-live="polite" className="text-sm text-danger">
        {state.error}
      </p>
    </form>
  );
}
