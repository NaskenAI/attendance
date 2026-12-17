"use client";

import { Tag } from "lucide-react";
import { useActionState } from "react";
import { SubmitButton } from "@/components/button";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { Field, FormMessage, SelectField } from "@/components/field";
import { FormDialog } from "@/components/form-dialog";
import { LabelForm } from "@/components/label-form";
import { Button } from "@/components/ui/button";
import { saveSharing, saveTimeSettings, setLabelArchived } from "../actions";
import { SharingFields, type SharingProps } from "../sharing-fields";

type SettingsProps = { timezone: string; timeZones: string[]; daily: number | null; weekly: number | null };

const asHours = (minutes: number | null) => (minutes === null ? "" : String(Math.round((minutes / 60) * 100) / 100));

export function TimeSettingsForm({ timezone, timeZones, daily, weekly }: SettingsProps) {
  const [state, action] = useActionState(saveTimeSettings, {});
  return (
    <form action={action} className="space-y-4">
      <SelectField
        key={timezone}
        id="timezone"
        name="timezone"
        label="Timezone"
        hint="Decides which day your time falls on, also for earlier time."
        defaultValue={timezone}
        options={(timeZones.includes(timezone) ? timeZones : [timezone, ...timeZones]).map((value) => ({ value, label: value.replaceAll("_", " ") }))}
        error={state.errors?.timezone?.[0]}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field name="daily" label="Hours per day (optional)" inputMode="decimal" hint="Such as 7.5" defaultValue={state.values?.daily ?? asHours(daily)} error={state.errors?.daily?.[0]} />
        <Field name="weekly" label="Hours per week (optional)" inputMode="decimal" hint="Such as 40" defaultValue={state.values?.weekly ?? asHours(weekly)} error={state.errors?.weekly?.[0]} />
      </div>
      <SubmitButton variant="outline" pendingLabel="Saving…">
        Save timezone and targets
      </SubmitButton>
      <FormMessage state={state} />
    </form>
  );
}

export function SharingForm(props: Omit<SharingProps, "error">) {
  const [state, action] = useActionState(saveSharing, {});
  return (
    <form action={action} className="space-y-4">
      <SharingFields {...props} error={state.errors?.people?.[0]} />
      <SubmitButton variant="outline" pendingLabel="Saving…">
        Save sharing
      </SubmitButton>
      <FormMessage state={state} />
    </form>
  );
}

export function Labels({ labels }: { labels: { id: string; name: string; archived: boolean }[] }) {
  return (
    <div className="space-y-3">
      {labels.length === 0 ? (
        <EmptyState icon={Tag} text="No labels yet" action={<NewLabel />} />
      ) : (
        <>
          <DataTable
            caption="My labels"
            columns={[{ label: "Label" }, { label: "Actions", hideLabel: true, wide: true }]}
            rows={labels
              .toSorted((a, b) => Number(a.archived) - Number(b.archived))
              .map((label) => ({
                key: label.id,
                cells: [
                  <span key="name">
                    {label.name}
                    {label.archived && <span className="block text-xs text-muted-foreground">Put away. Its time is kept.</span>}
                  </span>,
                  <div key="actions" className="flex flex-wrap gap-2 md:justify-end">
                    <FormDialog
                      trigger={
                        <Button variant="outline" aria-label={`Rename ${label.name}`}>
                          Rename
                        </Button>
                      }
                      title="Rename label"
                    >
                      {(close) => <LabelForm label={label} onDone={close} />}
                    </FormDialog>
                    <form action={setLabelArchived.bind(null, label.id, !label.archived)}>
                      <SubmitButton variant="outline" aria-label={`${label.archived ? "Use again" : "Put away"}: ${label.name}`}>
                        {label.archived ? "Use again" : "Put away"}
                      </SubmitButton>
                    </form>
                  </div>,
                ],
              }))}
          />
          <NewLabel />
        </>
      )}
    </div>
  );
}

function NewLabel() {
  return (
    <FormDialog trigger={<Button variant="outline">Add label</Button>} title="New label">
      {(close) => <LabelForm onDone={close} />}
    </FormDialog>
  );
}
