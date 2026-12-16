"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/button";
import { deleteMeeting } from "../actions";

export function DeleteMeeting({ id, name, cancelled }: { id: string; name: string; cancelled?: boolean }) {
  const [state, action] = useActionState(deleteMeeting.bind(null, id), {});
  return (
    <form action={action}>
      <SubmitButton
        variant="danger"
        pendingLabel="Deleting…"
        onClick={(event) => {
          const question = cancelled
            ? `Remove the cancellation of “${name}”?`
            : `Delete “${name}” with its attendance and notes? This cannot be undone.`;
          if (!window.confirm(question)) {
            event.preventDefault();
          }
        }}
      >
        {cancelled ? "Remove cancellation" : "Delete meeting"}
      </SubmitButton>
      <p aria-live="polite" className="text-sm text-danger">
        {state.error}
      </p>
    </form>
  );
}
