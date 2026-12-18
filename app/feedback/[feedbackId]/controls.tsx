"use client";

import { useActionState, useState } from "react";
import { SubmitButton } from "@/components/button";
import { Field, FormMessage, SelectField } from "@/components/field";
import { FormDialog, thenDone } from "@/components/form-dialog";
import { Button } from "@/components/ui/button";
import { notify } from "@/components/ui/sonner";
import { statuses, type FeedbackStatus } from "@/lib/feedback";
import { replyFeedback, setFeedbackStatus, type ReplyState } from "../actions";

export function ReplyForm({ id }: { id: string }) {
  const [state, action] = useActionState<ReplyState, FormData>(thenDone(replyFeedback.bind(null, id), () => {}, "Reply sent"), {});
  return (
    <form action={action} className="max-w-xl space-y-3" noValidate>
      <Field help="Plain text. The other person sees it in the request's history." key={state.values ? "kept" : "clear"} name="note" id="feedback-reply" label="Reply" multiline maxLength={5000} defaultValue={state.values?.note} error={state.errors?.note?.[0]} />
      <FormMessage state={state} />
      <SubmitButton variant="outline" pendingLabel="Sending…">
        Send reply
      </SubmitButton>
    </form>
  );
}

export function ChangeStatus({ id, current }: { id: string; current: FeedbackStatus }) {
  return (
    <FormDialog trigger={<Button variant="outline">Change status</Button>} title="Change the status" description="The sender sees the new status, and gets an email if email is set up.">
      {(close) => <StatusForm id={id} current={current} onDone={close} />}
    </FormDialog>
  );
}

function StatusForm({ id, current, onDone }: { id: string; current: FeedbackStatus; onDone: () => void }) {
  const [status, setStatus] = useState<FeedbackStatus>(current);
  const [state, action] = useActionState<ReplyState, FormData>(thenDone(setFeedbackStatus.bind(null, id, status), onDone, "Status saved"), {});
  return (
    <form action={action} className="space-y-4" noValidate>
      <SelectField help="Where the request stands. The sender sees the change."
        id="feedback-status"
        label="Status"
        options={Object.entries(statuses).map(([value, { label }]) => ({ value, label }))}
        value={status}
        onValueChange={(value) => setStatus(value as FeedbackStatus)}
      />
      <Field help={status === "wont_do" ? "The sender sees this reason." : "The sender sees this note with the new status."}
        name="reason"
        id="feedback-reason"
        label={status === "wont_do" ? "Why not?" : "Note (optional)"}
        multiline
        maxLength={2000}
        defaultValue={state.values?.reason}
        error={state.errors?.reason?.[0]}
      />
      {status === "done" && (
        <Field help="The pull request that fixed it. The sender sees it as Fixed in."
          name="fixed_in"
          id="feedback-fixed-in"
          label="Pull request link (optional)"
          type="url"
          placeholder="https://github.com/example/app/pull/12"
          defaultValue={state.values?.fixed_in}
          hint='The sender sees it as "Fixed in", with today’s date.'
          error={state.errors?.fixed_in?.[0]}
        />
      )}
      <FormMessage state={state} />
      <div className="flex justify-end">
        <SubmitButton pendingLabel="Saving…">Save status</SubmitButton>
      </div>
    </form>
  );
}

/** A ready-to-paste prompt, without the sender's name or email. */
export function CopyForClaude({ prompt }: { prompt: string }) {
  return (
    <Button
      variant="outline"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(prompt);
          notify("Prompt copied");
        } catch {
          notify("Couldn't copy. Select the text below instead.");
        }
      }}
    >
      Copy for Claude Code
    </Button>
  );
}
