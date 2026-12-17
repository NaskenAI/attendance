"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/button";
import type { ButtonSize, ButtonVariant } from "@/components/button-styles";
import { Field, FormMessage } from "@/components/field";
import { cancelScheduled, startScheduled } from "./actions";

type Scheduled = {
  projectId: string;
  date: string;
  /** "Start" today, or "Record" for a past date. */
  label: string;
  /** Which meeting this is, for screen readers. */
  about: string;
};

/** Starts a scheduled meeting in one tap. */
export function StartScheduled({
  projectId,
  date,
  label,
  about,
  variant = "secondary",
  size,
}: Scheduled & { variant?: ButtonVariant; size?: ButtonSize }) {
  const [started, start] = useActionState(startScheduled.bind(null, projectId, date), {});
  return (
    <form action={start}>
      <SubmitButton variant={variant} size={size} pendingLabel="Opening…" aria-label={`${label}: ${about}`}>
        {label}
      </SubmitButton>
      <FormMessage message={started.error} />
    </form>
  );
}

/** Cancels a scheduled meeting with a reason. */
export function CancelScheduled({ projectId, date, about }: Omit<Scheduled, "label">) {
  const [cancelled, cancel] = useActionState(cancelScheduled.bind(null, projectId, date), {});
  return (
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
  );
}

/** Records a past date late, or says that it was cancelled. */
export function ScheduledActions(meeting: Scheduled) {
  return (
    <div className="space-y-1">
      <StartScheduled {...meeting} />
      <CancelScheduled {...meeting} />
    </div>
  );
}
