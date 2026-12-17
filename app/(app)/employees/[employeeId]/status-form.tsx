"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/button";
import { FormMessage } from "@/components/field";
import { setEmployeeStatus } from "../actions";

export function StatusForm({ id, archived }: { id: string; archived: boolean }) {
  const [state, action] = useActionState(() => setEmployeeStatus(id, archived ? "active" : "archived"), {});
  return (
    <form action={action} className="space-y-2">
      <SubmitButton variant="outline">{archived ? "Restore employee" : "Archive employee"}</SubmitButton>
      <FormMessage state={state} />
    </form>
  );
}
