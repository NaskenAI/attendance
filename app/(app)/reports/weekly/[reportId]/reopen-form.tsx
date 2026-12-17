"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/button";
import { FormMessage } from "@/components/field";
import { reopenReport } from "../actions";

export function ReopenForm({ id }: { id: string }) {
  const [state, action] = useActionState(() => reopenReport(id), {});
  return (
    <form action={action} className="space-y-3 border-t pt-6">
      <p className="text-muted-foreground">Reopening lets the employee change this report and submit it again.</p>
      <SubmitButton variant="outline" pendingLabel="Reopening…">
        Reopen report
      </SubmitButton>
      <FormMessage state={state} />
    </form>
  );
}
