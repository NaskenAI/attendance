"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { FieldFrame } from "@/components/field";
import { Button } from "@/components/ui/button";
import { notify } from "@/components/ui/sonner";
import { Textarea } from "@/components/ui/textarea";
import { MAX_REPORT_TEXT, reportBoxes, type ReportText } from "@/lib/weekly-reports";
import { saveReport } from "../actions";

const PAUSE_MS = 1000;
const NEARLY_FULL = MAX_REPORT_TEXT - 500;

const same = (a: ReportText, b: ReportText) =>
  a.done === b.done && a.next_steps === b.next_steps && a.blockers === b.blockers;

/**
 * Text the server has not confirmed yet, or confirmed only just now. Someone who
 * leaves and comes straight back must not get the older draft the page was sent.
 */
const unconfirmed = new Map<string, ReportText>();
const CONFIRMED_AFTER_MS = 10_000;

type Props = {
  /** Who is writing what. Two people can use one browser. */
  draftKey: string;
  week: string;
  initial: ReportText;
  reopened: boolean;
};

/** Saves by itself after a pause in typing, until the report is submitted. */
/** The hints behind each box's ⓘ. */
const reportHelp: Record<keyof ReportText, string> = {
  done: "What you finished or moved forward this week, in a few lines.",
  next_steps: "Optional. What you plan to do next week.",
  blockers: "Optional. Anything in your way. Your manager reads this first.",
};

export function ReportEditor({ draftKey, week, initial, reopened }: Props) {
  const [text, setText] = useState(() => unconfirmed.get(draftKey) ?? initial);
  const [status, setStatus] = useState<{ message: string; failed?: boolean }>({ message: "" });
  const [submitting, setSubmitting] = useState(false);
  const [asking, setAsking] = useState(false);
  const [needsDone, setNeedsDone] = useState(false);
  const work = useRef({ latest: text, saved: initial, submitting: false });
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  // Next sends actions one at a time and in order, so an older draft never lands last.
  const saveDraft = useCallback(async () => {
    clearTimeout(timer.current);
    const current = work.current;
    const sending = current.latest;
    if (current.submitting || same(sending, current.saved)) return;
    setStatus({ message: "Saving…" });
    const { error } = await saveReport(week, sending, false).catch(() => ({
      error: "Not saved. Check your connection and try again.",
    }));
    if (current.submitting) return;
    if (error) return setStatus({ message: error, failed: true });
    current.saved = sending;
    setTimeout(() => {
      if (unconfirmed.get(draftKey) === sending) unconfirmed.delete(draftKey);
    }, CONFIRMED_AFTER_MS);
    if (same(current.latest, sending)) setStatus({ message: "Draft saved" });
  }, [draftKey, week]);

  useEffect(() => {
    // Back with text that may not have been saved: save it again.
    if (!same(work.current.latest, work.current.saved)) timer.current = setTimeout(saveDraft, PAUSE_MS);
    const warn = (event: BeforeUnloadEvent) => {
      if (!same(work.current.latest, work.current.saved)) event.preventDefault();
    };
    const hide = () => {
      if (document.visibilityState === "hidden") void saveDraft();
    };
    window.addEventListener("beforeunload", warn);
    document.addEventListener("visibilitychange", hide);
    return () => {
      window.removeEventListener("beforeunload", warn);
      document.removeEventListener("visibilitychange", hide);
      void saveDraft(); // Leaving for another page of the app.
    };
  }, [saveDraft]);

  function change(key: keyof ReportText, value: string) {
    const next = { ...work.current.latest, [key]: value };
    work.current.latest = next;
    unconfirmed.set(draftKey, next);
    setText(next);
    if (key === "done") setNeedsDone(false);
    setStatus({ message: "Saving…" });
    clearTimeout(timer.current);
    if (same(next, work.current.saved)) return setStatus({ message: "Draft saved" });
    timer.current = setTimeout(saveDraft, PAUSE_MS);
  }

  function ask() {
    if (work.current.latest.done.trim()) return setAsking(true);
    setNeedsDone(true);
    document.getElementById("done")?.focus();
  }

  async function submit() {
    clearTimeout(timer.current);
    work.current.submitting = true;
    setSubmitting(true);
    setStatus({ message: "Submitting…" });
    const sending = work.current.latest;
    const { error } = await saveReport(week, sending, true).catch(() => ({
      error: "Not submitted. Check your connection and try again.",
    }));
    if (!error) {
      unconfirmed.delete(draftKey);
      work.current.saved = sending; // The page now shows the locked report.
      notify("Report submitted");
      return;
    }
    work.current.submitting = false;
    setSubmitting(false);
    setStatus({ message: error, failed: true });
    return { error };
  }

  return (
    <div className="space-y-4">
      {Object.entries(reportBoxes).map(([name, { label, required }]) => {
        const key = name as keyof ReportText;
        const invalid = key === "done" && needsDone;
        const left = MAX_REPORT_TEXT - text[key].length;
        return (
          <FieldFrame
            key={key}
            id={key}
            label={required ? label : `${label} (optional)`}
            help={reportHelp[key]}
            required={required}
            hint={text[key].length > NEARLY_FULL && `${left} characters left`}
            error={invalid ? "Write what you did before submitting" : undefined}
          >
            <Textarea
              id={key}
              rows={required ? 8 : 4}
              maxLength={MAX_REPORT_TEXT}
              value={text[key]}
              disabled={submitting}
              required={required}
              aria-invalid={invalid}
              aria-describedby={[`${key}-help`, text[key].length > NEARLY_FULL && `${key}-hint`, invalid && "done-error"].filter(Boolean).join(" ")}
              onChange={(event) => change(key, event.target.value)}
              onBlur={() => void saveDraft()}
            />
          </FieldFrame>
        );
      })}
      <div className="flex flex-wrap items-center gap-4">
        <Button onClick={ask} disabled={submitting}>
          {reopened ? "Submit again" : "Submit report"}
        </Button>
        {status.failed && (
          <Button variant="outline" onClick={() => void saveDraft()}>
            Retry
          </Button>
        )}
        <p aria-live="polite" className={status.failed ? "text-destructive" : "text-muted-foreground"}>
          {status.message}
        </p>
      </div>
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title="Submit report?"
        description="You can't change it unless a manager reopens it."
        confirmLabel="Submit report"
        pendingLabel="Submitting…"
        action={submit}
      />
    </div>
  );
}
