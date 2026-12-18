"use client";

import { useActionState } from "react";
import { saveAttentionSettings, type SettingsState } from "@/app/attention/actions";
import { SubmitButton } from "@/components/button";
import { CheckboxField, FormMessage } from "@/components/field";

/** Two choices for each person: first-visit tips, and a morning email when something needs them. */
export function AttentionForm({ showTips, morningEmail }: { showTips: boolean; morningEmail: boolean }) {
  const [state, action] = useActionState<SettingsState, FormData>(saveAttentionSettings, {});
  return (
    <form action={action} className="space-y-3">
      <CheckboxField
        name="show_tips"
        label="Show tips"
        help="Shows a short tip the first time you open some pages. Field hints and other help stay either way."
        defaultChecked={showTips}
      />
      <CheckboxField
        name="morning_email"
        label="Email me a morning summary"
        help="An email in your morning listing what you still have to do. Nothing is sent on days with nothing to do."
        defaultChecked={morningEmail}
      />
      <FormMessage state={state} />
      <SubmitButton pendingLabel="Saving…">Save settings</SubmitButton>
    </form>
  );
}
