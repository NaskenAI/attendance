"use client";

import { useActionState, useState, useSyncExternalStore } from "react";
import { SubmitButton } from "@/components/button";
import { controlClass, Field, FormMessage } from "@/components/field";
import { currentTimeZoneName } from "@/lib/timezones";
import { saveClass, type ClassFormState } from "./actions";

const noSubscription = () => () => {};
const browserTimeZone = () => currentTimeZoneName(Intl.DateTimeFormat().resolvedOptions().timeZone);

type Props = { classId: string | null; timeZones: string[]; initial?: ClassFormState["values"] };

export function ClassForm({ classId, timeZones, initial }: Props) {
  const [state, action] = useActionState<ClassFormState, FormData>(saveClass.bind(null, classId), { values: initial });
  const detected = useSyncExternalStore(noSubscription, browserTimeZone, () => "");
  const [chosen, setChosen] = useState(initial?.timezone);
  const timezone = chosen ?? detected;
  const options = timezone && !timeZones.includes(timezone) ? [timezone, ...timeZones] : timeZones;
  const { values, errors } = state;

  return (
    <form action={action} className="max-w-xl space-y-4" noValidate>
      <Field
        name="name"
        label="Class name"
        required
        maxLength={120}
        autoComplete="off"
        defaultValue={values?.name}
        error={errors?.name?.[0]}
      />
      <Field
        name="description"
        label="Description (optional)"
        multiline
        maxLength={500}
        defaultValue={values?.description}
        error={errors?.description?.[0]}
      />
      <div>
        <label htmlFor="timezone-choice" className="font-medium">
          Timezone
        </label>
        <p id="timezone-hint" className="text-sm text-muted">
          Decides which day a session belongs to.
        </p>
        {/* React resets a form after its action runs, which would move the list
            back to its first option. The hidden input carries the real value. */}
        <input type="hidden" name="timezone" value={timezone} />
        <select
          key={JSON.stringify([detected, values])}
          id="timezone-choice"
          defaultValue={timezone}
          onChange={(event) => setChosen(event.target.value)}
          aria-invalid={Boolean(errors?.timezone)}
          aria-describedby={errors?.timezone ? "timezone-hint timezone-error" : "timezone-hint"}
          className={`mt-1 ${controlClass}`}
        >
          {options.map((name) => (
            <option key={name}>{name}</option>
          ))}
        </select>
        {errors?.timezone && (
          <p id="timezone-error" className="mt-1 text-sm text-danger">
            {errors.timezone[0]}
          </p>
        )}
      </div>
      <Field
        name="term_start_date"
        label="Term start date (optional)"
        hint="Used for “this term” in reports."
        type="date"
        defaultValue={values?.term_start_date}
        error={errors?.term_start_date?.[0]}
      />
      <Field
        name="low_attendance_threshold"
        label="Low attendance below (%)"
        hint="Reports highlight students under this percentage."
        inputMode="numeric"
        maxLength={3}
        required
        defaultValue={values?.low_attendance_threshold ?? "75"}
        error={errors?.low_attendance_threshold?.[0]}
      />
      <SubmitButton pendingLabel="Saving…">{classId ? "Save class" : "Create class"}</SubmitButton>
      <FormMessage saved={state.saved} message={state.message} />
    </form>
  );
}
