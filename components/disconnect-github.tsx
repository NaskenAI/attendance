"use client";

import { useActionState } from "react";
import { disconnectGitHub } from "@/app/github/actions";
import { SubmitButton } from "@/components/button";
import { FormMessage } from "@/components/field";

export function DisconnectGitHub({ employeeId }: { employeeId: string }) {
  const [state, action] = useActionState(() => disconnectGitHub(employeeId), {});
  return (
    <form action={action} className="space-y-2">
      <SubmitButton variant="outline" pendingLabel="Disconnecting…">
        Disconnect GitHub
      </SubmitButton>
      <p className="text-xs text-muted-foreground">Activity already saved with reports stays there.</p>
      <FormMessage state={state} />
    </form>
  );
}
