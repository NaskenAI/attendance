"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/button";
import { Field, FormMessage } from "@/components/field";
import { deleteEmployee } from "../actions";

export function DeleteForm({ id, name }: { id: string; name: string }) {
  const [state, action] = useActionState(deleteEmployee.bind(null, id), {});
  return (
    <form action={action} className="space-y-4" noValidate>
      <Field
        name="confirmation"
        label={`Type “${name}” to confirm`}
        required
        autoComplete="off"
        defaultValue={state.values?.confirmation ?? ""}
        error={state.errors?.confirmation?.[0]}
      />
      <SubmitButton variant="danger" pendingLabel="Deleting…">
        Delete permanently
      </SubmitButton>
      <FormMessage message={state.message} />
    </form>
  );
}
