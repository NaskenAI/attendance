"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/button";
import { Field, FormMessage } from "@/components/field";
import { cancelScheduled, startScheduled } from "./actions";

type Props = {
  projectId: string;
  date: string;
  /** "Start" today, or "Record attendance" for a past date. */
  label: string;
  /** Which meeting this is, for screen readers. */
  about: string;
  primary?: boolean;
};

/** Starts a scheduled meeting in one tap, or cancels it with a reason. */
export function ScheduledActions({ projectId, date, label, about, primary }: Props) {
  const [started, start] = useActionState(startScheduled.bind(null, projectId, date), {});
  const [cancelled, cancel] = useActionState(cancelScheduled.bind(null, projectId, date), {});
  return (
    <div className="space-y-1 pb-1">
      <form action={start}>
        <SubmitButton variant={primary ? "primary" : "secondary"} pendingLabel="Opening…" aria-label={`${label}: ${about}`}>
          {label}
        </SubmitButton>
        <FormMessage message={started.error} />
      </form>
      <details>
        <summary aria-label={`Mark as cancelled: ${about}`} className="inline-flex min-h-11 cursor-pointer items-center text-sm text-accent underline">
          Mark as cancelled
        </summary>
        <form action={cancel} className="space-y-3 pb-2" noValidate>
          <Field
            name="reason"
            id={`reason-${projectId}-${date}`}
            label="Reason"
            hint="For example, holiday."
            required
            maxLength={200}
            autoComplete="off"
            defaultValue={cancelled.values?.reason}
            error={cancelled.errors?.reason?.[0]}
          />
          <SubmitButton variant="secondary" pendingLabel="Saving…">
            Cancel this meeting
          </SubmitButton>
          <FormMessage message={cancelled.message} />
        </form>
      </details>
    </div>
  );
}
