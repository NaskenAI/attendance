"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/button";
import { Field, FormMessage } from "@/components/field";
import { FormDialog, thenDone } from "@/components/form-dialog";
import { Button } from "@/components/ui/button";
import { markAsLeft, type LeaveState } from "./actions";

type Props = {
  kind: "employee" | "manager";
  id: string;
  name: string;
  /** The earliest last day: their start date, or when they joined. */
  earliest: string;
  today: string;
};

/** Asks for the last working day and an optional private note, and says what happens. */
export function MarkAsLeft(props: Props) {
  const { kind, name } = props;
  const description =
    kind === "manager"
      ? `From the day after, ${name} can no longer sign in, and their access to every project ends. What they did keeps their name.`
      : `From the day after, ${name} can no longer sign in, any tech lead or manager access ends, review requests waiting for them are cancelled, and they leave team email. Meetings after that day never count as missed. Everything they did is kept, and you can restore them.`;
  return (
    <FormDialog trigger={
        <Button variant="outline" aria-label={`Mark ${name} as left`}>
          Mark as left
        </Button>
      } title={`Mark ${name} as left?`} description={description}>
      {(close) => <LeaveForm {...props} onDone={close} />}
    </FormDialog>
  );
}

function LeaveForm({ kind, id, earliest, today, onDone }: Props & { onDone: () => void }) {
  const [state, action] = useActionState<LeaveState, FormData>(thenDone(markAsLeft.bind(null, kind, id), onDone, "Marked as left"), {
    values: { last_day: today },
  });
  const { values, errors } = state;
  return (
    <form action={action} className="space-y-4" noValidate>
      <Field help="The last day they work. From the next day they can't sign in."
        name="last_day"
        id="leave-last-day"
        label="Last working day"
        type="date"
        min={earliest}
        defaultValue={values?.last_day}
        error={errors?.last_day?.[0]}
        hint="It can be today, a past day, or a day to come."
      />
      <Field help="Only managers and the Owner see this note. The person never does."
        name="note"
        id="leave-note"
        label="Private note (optional)"
        multiline
        maxLength={1000}
        defaultValue={values?.note}
        error={errors?.note?.[0]}
        hint="Only the owner and managers can read it."
      />
      <FormMessage state={state} />
      <div className="flex justify-end">
        <SubmitButton pendingLabel="Saving…">Mark as left</SubmitButton>
      </div>
    </form>
  );
}
