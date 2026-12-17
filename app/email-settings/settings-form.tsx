"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/button";
import { FormMessage } from "@/components/field";
import { saveEmailSettings, type EmailSettingsState } from "./actions";

type Props = { digests: boolean; submissions: boolean; isAdmin: boolean };

export function SettingsForm({ digests, submissions, isAdmin }: Props) {
  const [state, action] = useActionState<EmailSettingsState, FormData>(saveEmailSettings, {});
  const boxes = [
    { name: "digests", label: "Send me the weekly digest", checked: digests },
    ...(isAdmin ? [{ name: "submissions", label: "Email me each time someone submits", checked: submissions }] : []),
  ];
  return (
    // The key redraws the boxes after React resets the form.
    <form action={action} key={`${digests} ${submissions}`} className="space-y-3">
      {boxes.map(({ name, label, checked }) => (
        <label key={name} className="flex min-h-11 cursor-pointer items-center gap-2">
          <input type="checkbox" name={name} defaultChecked={checked} className="size-5 accent-accent" />
          {label}
        </label>
      ))}
      <SubmitButton pendingLabel="Saving…">Save</SubmitButton>
      <FormMessage saved={state.saved} message={state.message} />
    </form>
  );
}
