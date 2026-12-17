"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { buttonClass } from "@/components/button-styles";
import { controlClass } from "@/components/field";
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
export function ReportEditor({ draftKey, week, initial, reopened }: Props) {
  const [text, setText] = useState(() => unconfirmed.get(draftKey) ?? initial);
  const [status, setStatus] = useState<{ message: string; failed?: boolean }>({ message: "" });
  const [submitting, setSubmitting] = useState(false);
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
    if (error) return setStatus({ message: `! ${error}`, failed: true });
    current.saved = sending;
    setTimeout(() => {
      if (unconfirmed.get(draftKey) === sending) unconfirmed.delete(draftKey);
    }, CONFIRMED_AFTER_MS);
    if (same(current.latest, sending)) setStatus({ message: "✓ Draft saved" });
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
    if (same(next, work.current.saved)) return setStatus({ message: "✓ Draft saved" });
    timer.current = setTimeout(saveDraft, PAUSE_MS);
  }

  async function submit() {
    if (!work.current.latest.done.trim()) {
      setNeedsDone(true);
      document.getElementById("done")?.focus();
      return;
    }
    if (!window.confirm("Submit this report? You cannot change it afterwards unless an admin reopens it.")) return;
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
      return;
    }
    work.current.submitting = false;
    setSubmitting(false);
    setStatus({ message: `! ${error}`, failed: true });
  }

  return (
    <div className="space-y-4">
      {Object.entries(reportBoxes).map(([name, { label, required }]) => {
        const key = name as keyof ReportText;
        const invalid = key === "done" && needsDone;
        const left = MAX_REPORT_TEXT - text[key].length;
        return (
          <div key={key}>
            <label htmlFor={key} className="font-medium">
              {required ? label : `${label} (optional)`}
            </label>
            <textarea
              id={key}
              rows={required ? 8 : 4}
              maxLength={MAX_REPORT_TEXT}
              value={text[key]}
              disabled={submitting}
              required={required}
              aria-invalid={invalid}
              aria-describedby={invalid ? "done-error" : undefined}
              onChange={(event) => change(key, event.target.value)}
              onBlur={() => void saveDraft()}
              className={`mt-1 ${controlClass}`}
            />
            {invalid && (
              <p id="done-error" className="mt-1 text-sm text-danger">
                Write what you did before submitting
              </p>
            )}
            {text[key].length > NEARLY_FULL && <p className="text-sm text-muted">{left} characters left</p>}
          </div>
        );
      })}
      <div className="flex flex-wrap items-center gap-4">
        <button type="button" onClick={submit} disabled={submitting} className={buttonClass("primary")}>
          {reopened ? "Submit again" : "Submit report"}
        </button>
        {status.failed && (
          <button type="button" onClick={() => void saveDraft()} className={buttonClass("secondary")}>
            Retry
          </button>
        )}
        <p aria-live="polite" className={status.failed ? "font-medium text-danger" : "text-muted"}>
          {status.message}
        </p>
      </div>
    </div>
  );
}
