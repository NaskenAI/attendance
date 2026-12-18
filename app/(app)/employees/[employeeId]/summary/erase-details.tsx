"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/button";
import { Field, FormMessage } from "@/components/field";
import { eraseFormerEmployee } from "../../../leavers/actions";

type State = { message?: string; values?: { confirmation?: string } };

export function EraseDetails({ id, name }: { id: string; name: string }) {
  const [state, action] = useActionState<State, FormData>(async (_previous, formData) => {
    const confirmation = String(formData.get("confirmation") ?? "");
    const result = await eraseFormerEmployee(id, confirmation);
    return { ...result, values: { confirmation } };
  }, {});
  return (
    <form action={action} className="space-y-4" noValidate>
      <Field help="Type the name exactly as shown, so the details aren't erased by accident."
        name="confirmation"
        label={`Type “${name}” to confirm`}
        required
        autoComplete="off"
        defaultValue={state.values?.confirmation ?? ""}
      />
      <SubmitButton variant="destructive" pendingLabel="Erasing…">
        Erase personal details
      </SubmitButton>
      <FormMessage state={state} />
    </form>
  );
}
