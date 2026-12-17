"use client";

import { useActionState, useState, useSyncExternalStore } from "react";
import { SubmitButton } from "@/components/button";
import { controlClass, Field, FormMessage } from "@/components/field";
import { fullWeekdayNames, weekdayNames } from "@/lib/schedule";
import { currentTimeZoneName } from "@/lib/timezones";
import { saveProject, type ProjectFormState } from "./actions";

const noSubscription = () => () => {};
const browserTimeZone = () => currentTimeZoneName(Intl.DateTimeFormat().resolvedOptions().timeZone);

type Props = { projectId: string | null; timeZones: string[]; emailReady: boolean; initial?: ProjectFormState["values"] };

export function ProjectForm({ projectId, timeZones, emailReady, initial }: Props) {
  const [state, action] = useActionState<ProjectFormState, FormData>(saveProject.bind(null, projectId), { values: initial });
  const detected = useSyncExternalStore(noSubscription, browserTimeZone, () => "");
  const [chosen, setChosen] = useState(initial?.timezone);
  const timezone = chosen ?? detected;
  const options = timezone && !timeZones.includes(timezone) ? [timezone, ...timeZones] : timeZones;
  const { values, errors } = state;
  // A new project meets from Monday to Friday unless changed.
  const [weekdays, setWeekdays] = useState(
    () => new Set((initial?.weekdays ?? "1,2,3,4,5").split(",").filter(Boolean).map(Number)),
  );

  return (
    <form action={action} className="max-w-xl space-y-4" noValidate>
      <Field
        name="name"
        label="Project name"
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
          Used for meeting dates and times, and for reports.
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
        name="start_date"
        label="Start date (optional)"
        hint="Used for “since project start” in reports."
        type="date"
        defaultValue={values?.start_date}
        error={errors?.start_date?.[0]}
      />
      {/* The key redraws the boxes after React resets the form, as with the timezone. */}
      <fieldset key={JSON.stringify(values)} aria-describedby="weekdays-hint">
        <legend className="font-medium">Regular meeting days</legend>
        <p id="weekdays-hint" className="text-sm text-muted">
          {projectId && "Changes apply from today. Past dates stay as they were. "}
          Untick every day if there is no regular meeting.
        </p>
        <input type="hidden" name="weekdays" value={[...weekdays].sort().join(",")} />
        <div className="mt-1 flex flex-wrap gap-x-5">
          {weekdayNames.map((name, index) => {
            const day = index + 1;
            return (
              <label key={name} className="flex min-h-11 cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  className="size-5 accent-accent"
                  checked={weekdays.has(day)}
                  onChange={(event) => {
                    const next = new Set(weekdays);
                    if (event.currentTarget.checked) next.add(day);
                    else next.delete(day);
                    setWeekdays(next);
                  }}
                />
                {name}
              </label>
            );
          })}
        </div>
      </fieldset>
      <Field
        name="start_time"
        label="Usual start time"
        hint="In the project's timezone."
        type="time"
        defaultValue={values?.start_time ?? (projectId ? "" : "09:30")}
        error={errors?.start_time?.[0]}
      />
      <Field
        name="low_attendance_threshold"
        label="Low attendance below (%)"
        hint="Reports highlight employees under this percentage."
        inputMode="numeric"
        maxLength={3}
        required
        defaultValue={values?.low_attendance_threshold ?? "75"}
        error={errors?.low_attendance_threshold?.[0]}
      />
      {/* Redrawn after React resets the form, as above. */}
      <fieldset key={`reports ${JSON.stringify(values)}`} className="space-y-2">
        <legend className="font-medium">Weekly reports</legend>
        <label className="flex min-h-11 cursor-pointer items-center gap-2">
          <input
            type="checkbox"
            name="weekly_reports"
            className="size-5 accent-accent"
            defaultChecked={(values?.weekly_reports ?? "on") === "on"}
          />
          Ask employees for a report each week
        </label>
        <div>
          <label htmlFor="report_due_weekday" className="font-medium">
            Due by the end of
          </label>
          <p id="report-due-hint" className="text-sm text-muted">
            In the week after the one it covers. Submitted reports keep the due date they had.
          </p>
          <select
            id="report_due_weekday"
            name="report_due_weekday"
            defaultValue={values?.report_due_weekday ?? "1"}
            aria-describedby="report-due-hint"
            className={`mt-1 ${controlClass}`}
          >
            {fullWeekdayNames.map((name, index) => (
              <option key={name} value={index + 1}>
                {name}
              </option>
            ))}
          </select>
        </div>
        <label className="flex min-h-11 cursor-pointer items-center gap-2">
          <input
            type="checkbox"
            name="share_reports"
            aria-describedby="share-hint"
            className="size-5 accent-accent"
            defaultChecked={values?.share_reports === "on"}
          />
          Share reports with the team
        </label>
        <p id="share-hint" className="text-sm text-muted">
          Employees in this project can read each other&apos;s submitted reports, including earlier ones, and get the
          weekly digest. Drafts and GitHub activity stay private.
        </p>
        <label className="flex min-h-11 cursor-pointer items-center gap-2">
          <input
            type="checkbox"
            name="remind_day_before"
            className="size-5 accent-accent"
            defaultChecked={values?.remind_day_before === "on"}
          />
          Remind employees the day before the due date
        </label>
        {!emailReady && <p className="text-sm text-muted">Email isn&apos;t set up, so no digests or reminders are sent.</p>}
      </fieldset>
      <SubmitButton pendingLabel="Saving…">{projectId ? "Save project" : "Create project"}</SubmitButton>
      <FormMessage saved={state.saved} message={state.message} />
    </form>
  );
}
