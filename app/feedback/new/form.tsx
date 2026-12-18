"use client";

import { startTransition, useActionState, useState, useSyncExternalStore } from "react";
import { SubmitButton } from "@/components/button";
import { Field, FieldFrame, FormMessage, SelectField } from "@/components/field";
import { browserSummary, impacts, kinds, screenshotProblem, type FeedbackKind } from "@/lib/feedback";
import { screenshotUpload, sendFeedback, type FeedbackState } from "../actions";

type Props = { page: string | null; version: string | null };

const never = () => () => {};

/** What the app fills in, read in the browser. Shown before sending, and nothing else is captured. */
function useAutomatic() {
  const time_zone = useSyncExternalStore(never, () => Intl.DateTimeFormat().resolvedOptions().timeZone, () => "");
  const browser = useSyncExternalStore(never, () => browserSummary(navigator.userAgent), () => "");
  return { time_zone, browser };
}

export function FeedbackForm({ page, version }: Props) {
  const [state, dispatch] = useActionState<FeedbackState, FormData>(sendFeedback, {});
  const [kind, setKind] = useState<FeedbackKind | "">((state.values?.kind as FeedbackKind) ?? "");
  const [problem, setProblem] = useState<string>();
  const [uploading, setUploading] = useState(false);
  const automatic = useAutomatic();
  const { values, errors } = state;

  const checkFile = async (file: File | undefined) => {
    setProblem(file ? (screenshotProblem(file, new Uint8Array(await file.slice(0, 8).arrayBuffer())) ?? undefined) : undefined);
  };

  /** The screenshot goes straight to the private bucket first; the request then names it. */
  const submit = async (formData: FormData) => {
    const file = formData.get("file");
    formData.delete("file");
    if (file instanceof File && file.size > 0) {
      const wrong = screenshotProblem(file, new Uint8Array(await file.slice(0, 8).arrayBuffer()));
      if (wrong) return setProblem(wrong);
      setUploading(true);
      const target = await screenshotUpload(file.type as "image/png" | "image/jpeg");
      const body = new FormData();
      body.append("cacheControl", "3600");
      body.append("", file);
      const stored = "url" in target && (await fetch(target.url, { method: "PUT", body, headers: { "x-upsert": "false" } }).catch(() => null));
      setUploading(false);
      if (!stored || !stored.ok) return setProblem("message" in target ? target.message : "The screenshot couldn't be added. Send without it, or try again.");
      formData.set("screenshot", "path" in target ? target.path : "");
    }
    startTransition(() => dispatch(formData));
  };

  const details = kind ? kinds[kind].prompt : "Choose a type first";
  return (
    <form action={submit} className="max-w-xl space-y-4" noValidate>
      <SelectField help="Whether something is broken or you'd like something new."
        id="feedback-kind"
        name="kind"
        label="Type"
        placeholder="Choose one"
        options={Object.entries(kinds).map(([value, { label }]) => ({ value, label }))}
        value={kind}
        onValueChange={(value) => setKind(value as FeedbackKind)}
        error={errors?.kind?.[0]}
      />
      <Field help="A short summary, such as Report page is blank." name="title" id="feedback-title" label="Title" maxLength={150} defaultValue={values?.title} error={errors?.title?.[0]} />
      <Field help="The more you say, the faster it can be fixed or built." name="details" id="feedback-details" label="Details" hint={details} multiline maxLength={5000} defaultValue={values?.details} error={errors?.details?.[0]} />
      <SelectField help="Helps the Owner decide what to do first."
        id="feedback-impact"
        name="impact"
        label="How much does it affect your work?"
        placeholder="Choose one"
        options={Object.entries(impacts).map(([value, label]) => ({ value, label }))}
        defaultValue={values?.impact}
        error={errors?.impact?.[0]}
      />
      <FieldFrame help="A picture of the problem makes it much quicker to fix." id="feedback-file" label="Screenshot (optional)" hint="One PNG or JPEG image, up to 5 MB. Only you and the owner can see it." error={problem ?? errors?.screenshot?.[0]}>
        <input
          id="feedback-file"
          aria-describedby="feedback-file-help feedback-file-hint"
          name="file"
          type="file"
          accept="image/png,image/jpeg"
          onChange={(event) => checkFile(event.target.files?.[0])}
          className="block w-full text-sm file:mr-3 file:min-h-9 file:rounded-md file:border file:bg-card file:px-3"
        />
      </FieldFrame>
      <input type="hidden" name="page" value={page ?? ""} />
      <input type="hidden" name="time_zone" value={automatic.time_zone} />
      <input type="hidden" name="browser" value={automatic.browser} />
      <section aria-labelledby="sent-with" className="space-y-2 rounded-md border p-3">
        <h2 id="sent-with" className="font-medium">
          Sent with your request
        </h2>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
          <dt className="text-muted-foreground">Page</dt>
          <dd className="break-all">{page ?? "Not known"}</dd>
          <dt className="text-muted-foreground">App version</dt>
          <dd>{version ?? "Not known"}</dd>
          <dt className="text-muted-foreground">Time zone</dt>
          <dd>{automatic.time_zone || "Not known"}</dd>
          <dt className="text-muted-foreground">Browser</dt>
          <dd>{automatic.browser || "Not known"}</dd>
        </dl>
        <p className="text-xs text-muted-foreground">Nothing else is collected.</p>
      </section>
      <FormMessage state={state} />
      <SubmitButton pendingLabel="Sending…" disabled={uploading || Boolean(problem)}>
        {uploading ? "Adding screenshot…" : "Send"}
      </SubmitButton>
    </form>
  );
}
