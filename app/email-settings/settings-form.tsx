"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/button";
import { CheckboxField, FormMessage } from "@/components/field";
import { saveEmailSettings, type EmailSettingsState } from "./actions";

type Props = { digests: boolean; submissions: boolean; isAdmin: boolean };

export function SettingsForm({ digests, submissions, isAdmin }: Props) {
  const [state, action] = useActionState<EmailSettingsState, FormData>(saveEmailSettings, {});
  const boxes = [
    { name: "digests", label: "Send me the weekly digest", checked: digests },
    ...(isAdmin ? [{ name: "submissions", label: "Email me each time someone submits", checked: submissions }] : []),
  ];
  return (
    <form action={action} className="space-y-3">
      {boxes.map(({ name, label, checked }) => (
        <CheckboxField key={name} name={name} label={label} defaultChecked={checked} />
      ))}
      <SubmitButton pendingLabel="Saving…">Save email settings</SubmitButton>
      <FormMessage state={state} />
    </form>
  );
}
