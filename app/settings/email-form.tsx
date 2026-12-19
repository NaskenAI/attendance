"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/button";
import { CheckboxField, FormMessage } from "@/components/field";
import { saveEmailSettings, type EmailSettingsState } from "./email-actions";

type Props = { digests: boolean; submissions: boolean; isAdmin: boolean };

export function SettingsForm({ digests, submissions, isAdmin }: Props) {
  const [state, action] = useActionState<EmailSettingsState, FormData>(saveEmailSettings, {});
  const boxes = [
    { name: "digests", label: "Send me the weekly digest", help: "One email a week with what happened in your projects.", checked: digests },
    ...(isAdmin ? [{ name: "submissions", label: "Email me each time someone submits", help: "An email each time someone in your projects submits a weekly report.", checked: submissions }] : []),
  ];
  return (
    <form action={action} className="space-y-3">
      {boxes.map(({ name, label, help, checked }) => (
        <CheckboxField key={name} name={name} label={label} help={help} defaultChecked={checked} />
      ))}
      <SubmitButton pendingLabel="Saving…">Save email settings</SubmitButton>
      <FormMessage state={state} />
    </form>
  );
}
