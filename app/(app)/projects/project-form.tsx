"use client";

import { useActionState, useState, useSyncExternalStore } from "react";
import { SubmitButton } from "@/components/button";
import { CheckboxField, Field, FormMessage, SelectField } from "@/components/field";
import { Checkbox } from "@/components/ui/checkbox";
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
      <SelectField
        id="timezone-choice"
        name="timezone"
        label="Timezone"
        hint="Used for meeting dates and times, and for reports."
        value={timezone}
        onValueChange={setChosen}
        options={options.map((name) => ({ value: name, label: name }))}
        error={errors?.timezone?.[0]}
      />
      <Field
        name="start_date"
        label="Start date (optional)"
        hint="Used for “since project start” in reports."
        type="date"
        defaultValue={values?.start_date}
        error={errors?.start_date?.[0]}
      />
      <h2 className="pt-4 text-base font-medium">Regular meetings</h2>
      <fieldset aria-describedby="weekdays-hint">
        <legend className="font-medium">Regular meeting days</legend>
        <input type="hidden" name="weekdays" value={[...weekdays].sort().join(",")} />
        <div className="flex flex-wrap gap-x-4">
          {weekdayNames.map((name, index) => {
            const day = index + 1;
            return (
              <label key={name} className="flex min-h-9 cursor-pointer items-center gap-2 pointer-coarse:min-h-11">
                {/* onClick, because Radix also reports React's reset of the form as a change. */}
                <Checkbox
                  checked={weekdays.has(day)}
                  onClick={() => {
                    const next = new Set(weekdays);
                    if (!next.delete(day)) next.add(day);
                    setWeekdays(next);
                  }}
                />
                {name}
              </label>
            );
          })}
        </div>
        <p id="weekdays-hint" className="text-xs text-muted-foreground">
          {projectId && "Changes apply from today. Past dates stay as they were. "}
          Untick every day if there is no regular meeting.
        </p>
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
      <h2 className="pt-4 text-base font-medium">Weekly reports</h2>
      <CheckboxField
        name="weekly_reports"
        label="Ask employees for a report each week"
        defaultChecked={(values?.weekly_reports ?? "on") === "on"}
      />
      <SelectField
        id="report_due_weekday"
        name="report_due_weekday"
        label="Due by the end of"
        hint="In the week after the one it covers. Submitted reports keep the due date they had."
        defaultValue={values?.report_due_weekday ?? "1"}
        options={fullWeekdayNames.map((name, index) => ({ value: String(index + 1), label: name }))}
      />
      <CheckboxField
        name="share_reports"
        label="Share reports with the team"
        hint="Employees in this project can read each other's submitted reports, including earlier ones, and get the weekly digest. Drafts and GitHub activity stay private."
        defaultChecked={values?.share_reports === "on"}
      />
      <CheckboxField
        name="remind_day_before"
        label="Remind employees the day before the due date"
        hint={!emailReady && "Email isn't set up, so no digests or reminders are sent."}
        defaultChecked={values?.remind_day_before === "on"}
      />
      <SubmitButton pendingLabel="Saving…">{projectId ? "Save project" : "Create project"}</SubmitButton>
      <FormMessage state={state} />
    </form>
  );
}
