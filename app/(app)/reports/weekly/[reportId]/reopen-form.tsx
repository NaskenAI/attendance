"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/button";
import { FormMessage } from "@/components/field";
import { reopenReport } from "../actions";

export function ReopenForm({ id }: { id: string }) {
  const [state, action] = useActionState(() => reopenReport(id), {});
  return (
    <form action={action} className="space-y-2 border-t border-line pt-5">
      <p className="text-muted">Reopening lets the employee change this report and submit it again.</p>
      <SubmitButton variant="secondary" pendingLabel="Reopening…">
        Reopen report
      </SubmitButton>
      <FormMessage message={state.message} />
    </form>
  );
}
