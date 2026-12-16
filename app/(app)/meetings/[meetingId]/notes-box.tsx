"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { buttonClass } from "@/components/button-styles";
import { controlClass } from "@/components/field";
import { MAX_NOTES } from "@/lib/notes";
import { ReplyError, send } from "@/lib/send";

const PAUSE_MS = 800;
const NEARLY_FULL = MAX_NOTES - 1000;

type Notes = { notes: string; version: number };
type Status = "idle" | "waiting" | "saving" | "saved" | "failed";

const messages: Record<Status, string> = {
  idle: "",
  waiting: "Saving…",
  saving: "Saving…",
  saved: "✓ Saved",
  failed: "! Not saved",
};

/** Saves by itself after a pause in typing, and never overwrites someone else's notes. */
export function NotesBox({ meetingId, initial }: { meetingId: string; initial: Notes }) {
  const [text, setText] = useState(initial.notes);
  const [status, setStatus] = useState<Status>("idle");
  const [conflict, setConflict] = useState<Notes | null>(null);
  // What the server has, what is in the box, and whether a save is under way.
  const work = useRef({ saved: initial, latest: initial.notes, running: false, paused: false });
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const flush = useCallback(async () => {
    clearTimeout(timer.current);
    const current = work.current;
    if (current.running || current.paused || current.latest === current.saved.notes) return;
    current.running = true;
    setStatus("saving");
    let result: Status = "saved";
    while (result === "saved" && !current.paused && current.latest !== current.saved.notes) {
      const sending = current.latest;
      try {
        const body = { notes: sending, version: current.saved.version };
        const { version } = await send<{ version: number }>(`/meetings/${meetingId}/notes`, body);
        current.saved = { notes: sending, version };
      } catch (error) {
        const theirs = error instanceof ReplyError && error.status === 409 ? (error.body as Notes) : null;
        if (theirs?.notes === sending) {
          current.saved = theirs; // An earlier try did arrive, but its answer was lost.
        } else {
          result = "failed";
          if (theirs) {
            current.paused = true;
            setConflict(theirs);
          }
        }
      }
    }
    current.running = false;
    setStatus(result);
  }, [meetingId]);

  function change(value: string) {
    setText(value);
    work.current.latest = value;
    if (work.current.paused) return;
    clearTimeout(timer.current);
    if (!work.current.running && value === work.current.saved.notes) {
      setStatus("saved"); // Typed something, then undid it.
      return;
    }
    setStatus("waiting");
    timer.current = setTimeout(flush, PAUSE_MS);
  }

  function resolve(keepMine: boolean) {
    if (!conflict) return;
    work.current.saved = conflict;
    work.current.paused = false;
    setConflict(null);
    if (keepMine) {
      void flush();
    } else {
      setText(conflict.notes);
      work.current.latest = conflict.notes;
      setStatus("idle");
    }
  }

  useEffect(() => {
    /** Shows newer notes, unless there is unsaved typing here. */
    const refresh = async () => {
      if (document.visibilityState === "hidden") return void flush();
      const isClean = () => {
        const { running, paused, latest, saved } = work.current;
        return !running && !paused && latest === saved.notes;
      };
      if (!isClean()) return;
      try {
        const { notes, version } = await send<Notes>(`/meetings/${meetingId}/attendance`);
        if (!isClean() || version <= work.current.saved.version) return;
        work.current.saved = { notes, version };
        work.current.latest = notes;
        setText(notes);
        setStatus("idle");
      } catch {
        // The next visit tries again.
      }
    };
    const first = setTimeout(refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearTimeout(first);
      document.removeEventListener("visibilitychange", refresh);
      // Leaving the page must not lose the last few words.
      void flush();
    };
  }, [meetingId, flush]);

  const unsaved = ["waiting", "saving", "failed"].includes(status);
  useEffect(() => {
    if (!unsaved) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);

  return (
    <section className="space-y-2">
      <div className="flex items-end justify-between gap-3">
        <label htmlFor="notes" className="text-lg font-semibold">
          Discussion notes
        </label>
        <p role="status" className={`text-sm ${status === "failed" ? "font-medium text-danger" : "text-muted"}`}>
          {messages[status]}
        </p>
      </div>
      <p id="notes-hint" className="text-sm text-muted">
        What was discussed. Notes save by themselves.
      </p>
      <textarea
        id="notes"
        rows={8}
        maxLength={MAX_NOTES}
        value={text}
        onChange={(event) => change(event.currentTarget.value)}
        onBlur={() => void flush()}
        aria-describedby="notes-hint notes-count"
        className={controlClass}
      />
      <p id="notes-count" className="text-sm text-muted">
        {text.length >= NEARLY_FULL &&
          `${text.length.toLocaleString("en-IN")} of ${MAX_NOTES.toLocaleString("en-IN")} characters used`}
      </p>
      {status === "failed" && !conflict && (
        <button type="button" className={buttonClass("danger")} onClick={() => void flush()}>
          Retry saving notes
        </button>
      )}
      {conflict && (
        <div role="alert" className="space-y-3 rounded-lg border border-danger p-4">
          <p className="font-medium text-danger">
            Someone else changed these notes while you were typing. Yours are not saved yet.
          </p>
          <p className="text-sm font-medium">Their version:</p>
          <p className="max-h-60 overflow-y-auto text-sm break-words whitespace-pre-wrap">{conflict.notes || "(empty)"}</p>
          <div className="flex flex-wrap gap-3">
            <button type="button" className={buttonClass("secondary")} onClick={() => resolve(false)}>
              Use theirs
            </button>
            <button type="button" className={buttonClass("secondary")} onClick={() => resolve(true)}>
              Replace with mine
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
