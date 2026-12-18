"use client";

import { useActionState, useTransition } from "react";
import { SubmitButton } from "@/components/button";
import { CheckboxField, Field, FormMessage, SelectField } from "@/components/field";
import { FormDialog, thenDone } from "@/components/form-dialog";
import { Button } from "@/components/ui/button";
import { notify } from "@/components/ui/sonner";
import { reviewDraft, submitDraft, type ReviewState } from "../../actions";

export function SendForReview({ id }: { id: string }) {
  const [pending, start] = useTransition();
  return (
    <Button
      disabled={pending}
      onClick={() =>
        start(async () => {
          notify((await submitDraft(id)).message ?? "Sent for review");
        })
      }
    >
      {pending ? "Sending…" : "Send for review"}
    </Button>
  );
}

const decisions = {
  publish: { label: "Publish", title: "Publish this?", note: "Note for the writer (optional)", done: "Published" },
  changes: { label: "Ask for changes", title: "Ask for changes", note: "What should change?", done: "Asked for changes" },
  decline: { label: "Decline", title: "Decline this?", note: "Why is it declined?", done: "Declined" },
} as const;

type ReviewProps = { id: string; decision: keyof typeof decisions; suggestion: boolean; /** The page changed after the suggestion was written. */ stale?: boolean };

export function Review({ id, decision, suggestion, stale = false }: ReviewProps) {
  const words = decisions[decision];
  return (
    <FormDialog trigger={<Button variant={decision === "publish" ? "default" : "outline"}>{words.label}</Button>} title={words.title}>
      {(close) => <ReviewForm id={id} decision={decision} suggestion={suggestion} stale={stale} onDone={close} />}
    </FormDialog>
  );
}

function ReviewForm({ id, decision, suggestion, stale, onDone }: ReviewProps & { onDone: () => void }) {
  const words = decisions[decision];
  const [state, action] = useActionState<ReviewState, FormData>(thenDone(reviewDraft.bind(null, id, decision), onDone, words.done), {});
  return (
    <form action={action} className="space-y-4" noValidate>
      {decision === "publish" && suggestion && (
        <SelectField hint="If you choose Changed the rules, everyone who confirmed this page has to read it and confirm again." help="Small fix keeps who has read it; Changed the rules asks everyone to read it again."
          id="review-change"
          name="change"
          label="What kind of change is this?"
          options={[
            { value: "small_fix", label: "Small fix: people who confirmed stay confirmed" },
            { value: "rules_changed", label: "Changed the rules: everyone confirms again" },
          ]}
          defaultValue={state.values?.change ?? "small_fix"}
          error={state.errors?.change?.[0]}
        />
      )}
      {decision === "publish" && stale && (
        <CheckboxField
          name="anyway"
          label="Publish anyway"
          help="The page changed after this was written; publishing replaces those newer changes with this version."
          defaultChecked={state.values?.anyway === "on"}
        />
      )}
      <Field help="The writer sees this on My drafts." name="note" id="review-note" label={words.note} multiline maxLength={1000} defaultValue={state.values?.note} error={state.errors?.note?.[0]} />
      <FormMessage state={state} />
      <div className="flex justify-end">
        <SubmitButton pendingLabel="Saving…">{words.label}</SubmitButton>
      </div>
    </form>
  );
}
