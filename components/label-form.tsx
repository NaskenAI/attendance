"use client";

import { useActionState } from "react";
import { addLabel, renameLabel, type LabelState } from "@/app/time/actions";
import { SubmitButton } from "@/components/button";
import { Field, FormMessage } from "@/components/field";
import { notify } from "@/components/ui/sonner";

/** Adds a label, or renames the one it is given. */
export function LabelForm({ label, onDone }: { label?: { id: string; name: string }; onDone: (id?: string) => void }) {
  const save = label ? renameLabel.bind(null, label.id) : addLabel;
  const [state, action] = useActionState(async (previous: LabelState, formData: FormData) => {
    const next = await save(previous, formData);
    if (next.saved) {
      notify(next.saved);
      onDone(next.id);
    }
    return next.saved ? {} : next;
  }, {});
  return (
    <form action={action} className="space-y-4">
      <Field help="A name for time that isn't a project, such as Training." id="label-name" name="name" label="Name" maxLength={60} required defaultValue={state.values?.name ?? label?.name} error={state.errors?.name?.[0]} />
      <FormMessage state={state} />
      <div className="flex justify-end">
        <SubmitButton pendingLabel="Saving…">{label ? "Rename label" : "Add label"}</SubmitButton>
      </div>
    </form>
  );
}
