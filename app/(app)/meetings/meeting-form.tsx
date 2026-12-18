"use client";

import { useActionState, useState, useSyncExternalStore } from "react";
import { SubmitButton } from "@/components/button";
import { Field, FormMessage } from "@/components/field";
import { meetingName, nowIn, zoneName } from "@/lib/dates";
import type { MeetingFormState } from "./actions";

const MINUTE = 60_000;
const everyFewSeconds = (onChange: () => void) => {
  const timer = setInterval(onChange, 5000);
  return () => clearInterval(timer);
};

type Props = {
  save: (previous: MeetingFormState, formData: FormData) => Promise<MeetingFormState>;
  submitLabel: string;
  pendingLabel: string;
  timeZone: string;
  /** When the server made the page, so the first browser render matches it. */
  renderedAt: number;
  /** Leave out for a new meeting, which starts now. */
  initial?: { date: string; time: string; name: string };
};

/**
 * Date, time and name of a meeting. For a new meeting the date and time follow
 * the clock until someone changes them. The name follows both until edited.
 */
export function MeetingForm({ save, submitLabel, pendingLabel, timeZone, renderedAt, initial }: Props) {
  const [state, action] = useActionState(save, {});
  const minute = useSyncExternalStore(
    everyFewSeconds,
    () => Math.floor(Date.now() / MINUTE),
    () => Math.floor(renderedAt / MINUTE),
  );
  const now = initial ?? nowIn(timeZone, new Date(minute * MINUTE));
  const [chosenDate, setDate] = useState<string>();
  const [chosenTime, setTime] = useState<string>();
  const hasOwnName = initial && initial.name !== meetingName(initial.date, initial.time);
  const [chosenName, setName] = useState(hasOwnName ? initial.name : undefined);

  const date = chosenDate ?? now.date;
  const time = chosenTime ?? now.time;
  const name = chosenName ?? (date && time ? meetingName(date, time) : "");

  return (
    <form action={action} className="space-y-4" noValidate>
      <div className="grid grid-cols-2 items-end gap-3">
        <Field help="The day the meeting is held."
          name="meeting_date"
          label="Date"
          type="date"
          required
          value={date}
          onChange={(event) => setDate(event.currentTarget.value)}
          error={state.errors?.meeting_date?.[0]}
        />
        <Field help="When it starts, in the project's time zone."
          name="start_time"
          label={`Start time (${zoneName(timeZone)})`}
          type="time"
          required
          value={time}
          onChange={(event) => setTime(event.currentTarget.value)}
          error={state.errors?.start_time?.[0]}
        />
      </div>
      <Field help="A short name people recognise, such as Daily standup."
        name="name"
        label="Meeting name"
        maxLength={120}
        autoComplete="off"
        value={name}
        onChange={(event) => setName(event.currentTarget.value)}
        error={state.errors?.name?.[0]}
      />
      <FormMessage state={{ message: state.message }} />
      <div className="flex justify-end">
        <SubmitButton pendingLabel={pendingLabel}>{submitLabel}</SubmitButton>
      </div>
    </form>
  );
}
