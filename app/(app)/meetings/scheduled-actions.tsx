"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/button";
import { Field, FormMessage } from "@/components/field";
import { FormDialog, thenDone } from "@/components/form-dialog";
import { Button, type ButtonStyle } from "@/components/ui/button";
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
  variant = "outline",
}: Scheduled & Pick<ButtonStyle, "variant">) {
  const [started, start] = useActionState(startScheduled.bind(null, projectId, date), {});
  return (
    <form action={start}>
      <SubmitButton variant={variant} pendingLabel="Opening…" aria-label={`${label}: ${about}`}>
        {label}
      </SubmitButton>
      <FormMessage state={{ message: started.error }} />
    </form>
  );
}

type CancelProps = Omit<Scheduled, "label">;

/** Cancels a scheduled meeting with a reason. */
export function CancelScheduled(props: CancelProps) {
  return (
    <FormDialog
      trigger={
        <Button variant="ghost" aria-label={`Mark as cancelled: ${props.about}`}>
          Mark as cancelled
        </Button>
      }
      title="Cancel this meeting?"
      description="Nobody is counted as missing it. The reason shows in the list of meetings."
    >
      {(close) => <CancelForm {...props} onDone={close} />}
    </FormDialog>
  );
}

function CancelForm({ projectId, date, onDone }: CancelProps & { onDone: () => void }) {
  const [state, action] = useActionState(
    thenDone(cancelScheduled.bind(null, projectId, date), onDone, "Meeting cancelled"),
    {},
  );
  return (
    <form action={action} className="space-y-4" noValidate>
      <Field help="Why it's cancelled. It shows on the meeting, so people know."
        name="reason"
        label="Reason"
        hint="For example, holiday."
        required
        maxLength={200}
        autoComplete="off"
        defaultValue={state.values?.reason}
        error={state.errors?.reason?.[0]}
      />
      <FormMessage state={{ message: state.message }} />
      <div className="flex justify-end">
        <SubmitButton pendingLabel="Saving…">Cancel this meeting</SubmitButton>
      </div>
    </form>
  );
}

/** Records a past date late, or says that it was cancelled. */
export function ScheduledActions(meeting: Scheduled) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <StartScheduled {...meeting} />
      <CancelScheduled {...meeting} />
    </div>
  );
}
