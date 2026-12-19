"use client";

import { useActionState, useOptimistic, useTransition } from "react";
import { saveAttentionSettings, type SettingsState } from "@/app/attention/actions";
import { saveTheme } from "@/app/theme/actions";
import { saveTargets, saveTimeZoneSetting } from "@/app/time/actions";
import { SubmitButton } from "@/components/button";
import { CheckboxField, Field, FieldLegend, FormMessage, SelectField } from "@/components/field";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { themes, type Theme } from "@/lib/theme";

const asHours = (minutes: number | null) => (minutes === null ? "" : String(Math.round((minutes / 60) * 100) / 100));

export function TimeZoneForm({ timezone, timeZones }: { timezone: string; timeZones: string[] }) {
  const [state, action] = useActionState(saveTimeZoneSetting, {});
  return (
    <form action={action} className="space-y-3">
      <SelectField
        help="Every time and date in the app is shown in this zone, and your hours fall on its days."
        key={timezone}
        id="timezone"
        name="timezone"
        label="Time zone"
        hint="Set from your browser the first time you signed in."
        defaultValue={timezone}
        options={(timeZones.includes(timezone) ? timeZones : [timezone, ...timeZones]).map((value) => ({ value, label: value.replaceAll("_", " ") }))}
        error={state.errors?.timezone?.[0]}
      />
      <SubmitButton variant="outline" pendingLabel="Saving…">
        Save time zone
      </SubmitButton>
      <FormMessage state={state} />
    </form>
  );
}

export function TargetsForm({ daily, weekly }: { daily: number | null; weekly: number | null }) {
  const [state, action] = useActionState(saveTargets, {});
  return (
    <form action={action} className="space-y-3">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field help="Optional. Your daily target, so My time shows how far you are." name="daily" label="Hours per day (optional)" placeholder="8" inputMode="decimal" hint="Such as 7.5" defaultValue={state.values?.daily ?? asHours(daily)} error={state.errors?.daily?.[0]} />
        <Field help="Optional. Your weekly target, so My time shows how far you are." name="weekly" label="Hours per week (optional)" placeholder="40" inputMode="decimal" hint="Such as 40" defaultValue={state.values?.weekly ?? asHours(weekly)} error={state.errors?.weekly?.[0]} />
      </div>
      <SubmitButton variant="outline" pendingLabel="Saving…">
        Save targets
      </SubmitButton>
      <FormMessage state={state} />
    </form>
  );
}

/** One of the two personal attention settings; the other goes along unchanged. */
function AttentionSetting({ name, other, checked, label, help }: { name: "show_tips" | "morning_email"; other: { name: string; on: boolean }; checked: boolean; label: string; help: string }) {
  const [state, action] = useActionState<SettingsState, FormData>(saveAttentionSettings, {});
  return (
    <form action={action} className="space-y-2">
      {other.on && <input type="hidden" name={other.name} value="on" />}
      <CheckboxField name={name} label={label} help={help} defaultChecked={checked} />
      <FormMessage state={state} />
      <SubmitButton variant="outline" pendingLabel="Saving…">
        Save
      </SubmitButton>
    </form>
  );
}

export function MorningForm({ morningEmail, showTips }: { morningEmail: boolean; showTips: boolean }) {
  return (
    <AttentionSetting
      name="morning_email"
      other={{ name: "show_tips", on: showTips }}
      checked={morningEmail}
      label="Email me a morning summary"
      help="An email in your morning listing what you still have to do. Nothing is sent on days with nothing to do."
    />
  );
}

export function TipsForm({ morningEmail, showTips }: { morningEmail: boolean; showTips: boolean }) {
  return (
    <AttentionSetting
      name="show_tips"
      other={{ name: "morning_email", on: morningEmail }}
      checked={showTips}
      label="Show tips"
      help="Shows a short tip the first time you open some pages. Field hints and other help stay either way."
    />
  );
}

/** Saved as soon as it is chosen, for this browser. */
export function ThemeForm({ theme }: { theme: Theme }) {
  const [shown, show] = useOptimistic(theme);
  const [, start] = useTransition();
  return (
    <fieldset className="space-y-2">
      <FieldLegend id="theme" label="Theme" help="Light, dark, or whatever your device uses. It applies to this browser." />
      <RadioGroup value={shown} aria-label="Theme" aria-describedby="theme-help" className="flex flex-wrap gap-x-6 gap-y-2">
        {Object.entries(themes).map(([value, label]) => (
          <label key={value} className="flex min-h-9 cursor-pointer items-center gap-2">
            <RadioGroupItem
              value={value}
              onClick={() =>
                start(async () => {
                  show(value as Theme);
                  const choice = new FormData();
                  choice.set("theme", value);
                  await saveTheme(choice);
                })
              }
            />
            {label}
          </label>
        ))}
      </RadioGroup>
    </fieldset>
  );
}
