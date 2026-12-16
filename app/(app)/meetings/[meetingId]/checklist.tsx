"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { buttonClass } from "@/components/button-styles";
import type { ChecklistEmployee } from "@/lib/report";
import { send } from "@/lib/send";

type Entry = { attended: boolean; save: "idle" | "saving" | "saved" | "failed" };

const REFRESH_MS = 15_000;

export function AttendanceChecklist({ meetingId, employees }: { meetingId: string; employees: ChecklistEmployee[] }) {
  const url = `/meetings/${meetingId}/attendance`;
  const [entries, setEntries] = useState<Record<string, Entry>>(() =>
    Object.fromEntries(employees.map(({ id, attended }) => [id, { attended, save: "idle" }])),
  );
  const [marking, setMarking] = useState(false);
  const [markingFailed, setMarkingFailed] = useState(false);
  // One queue per employee: taps on the same person save in order, and only
  // the latest choice is sent. Different people save side by side.
  const queues = useRef(new Map<string, { wanted: boolean; running: boolean; failed: boolean; settledAt: number }>());

  async function save(employeeId: string, attended: boolean) {
    const setEntry = (entry: Entry) => setEntries((current) => ({ ...current, [employeeId]: entry }));
    const queue = queues.current.get(employeeId) ?? { wanted: attended, running: false, failed: false, settledAt: 0 };
    queues.current.set(employeeId, queue);
    queue.wanted = attended;
    setEntry({ attended, save: "saving" });
    if (queue.running) return;

    queue.running = true;
    let sent: boolean;
    do {
      sent = queue.wanted;
      try {
        await send(url, { employee_id: employeeId, attended: sent });
        queue.failed = false;
      } catch {
        queue.failed = true;
      }
    } while (queue.wanted !== sent);
    queue.running = false;
    queue.settledAt = performance.now();
    setEntry({ attended: sent, save: queue.failed ? "failed" : "saved" });
  }

  /** Shows ticks other admins have made, without touching unsaved ones here. */
  const refresh = useCallback(async () => {
    const startedAt = performance.now();
    let attended: Set<string>;
    try {
      attended = new Set((await send<{ attended: string[] }>(url)).attended);
    } catch {
      return; // The next refresh tries again.
    }
    setEntries((current) =>
      Object.fromEntries(
        Object.entries(current).map(([id, entry]) => {
          const queue = queues.current.get(id);
          // This reply may be older than a save made while it was on its way.
          const keep = queue && (queue.running || queue.failed || queue.settledAt >= startedAt);
          return [id, keep || attended.has(id) === entry.attended ? entry : { attended: attended.has(id), save: "idle" }];
        }),
      ),
    );
  }, [url]);

  useEffect(() => {
    const refreshIfVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    // Straight away too: going back to this page can show old ticks.
    const first = setTimeout(refreshIfVisible);
    const timer = setInterval(refreshIfVisible, REFRESH_MS);
    document.addEventListener("visibilitychange", refreshIfVisible);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshIfVisible);
    };
  }, [refresh]);

  const failed = employees.filter(({ id }) => entries[id].save === "failed");
  const unsaved = employees.some(({ id }) => ["failed", "saving"].includes(entries[id].save));
  useEffect(() => {
    if (!unsaved) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);

  async function markEveryone() {
    setMarking(true);
    setMarkingFailed(false);
    try {
      await send(url, { everyone: true });
      await refresh();
    } catch {
      setMarkingFailed(true);
    }
    setMarking(false);
  }

  const attended = employees.filter(({ id }) => entries[id].attended).length;
  const missed = employees.length - attended;

  return (
    <div className="space-y-4">
      <div className="sticky top-0 z-10 -mx-4 space-y-2 border-b border-line bg-page px-4 py-3">
        <p role="status" className="flex flex-wrap gap-x-4 font-medium">
          <span className="text-good">Attended {attended}</span>
          <span>Expected {employees.length}</span>
          <span className="text-danger">Missed {missed}</span>
        </p>
        {failed.length > 0 && (
          <div role="alert" className="flex flex-wrap items-center gap-3 font-medium text-danger">
            {failed.length} not saved. Check your connection.
            <button
              type="button"
              className={buttonClass("danger")}
              onClick={() => failed.forEach(({ id }) => void save(id, entries[id].attended))}
            >
              Retry all
            </button>
          </div>
        )}
      </div>

      <button
        type="button"
        disabled={marking || missed === 0}
        className={`${buttonClass("secondary")} w-full`}
        onClick={markEveryone}
      >
        {marking ? "Marking…" : missed === 0 ? "✓ Everyone attended" : "Mark everyone attended"}
      </button>
      <p aria-live="polite" className="font-medium text-danger empty:hidden">
        {markingFailed && "Not everyone was marked. Try again."}
      </p>

      <ul className="divide-y divide-line rounded-lg border border-line bg-surface">
        {employees.map(({ id, full_name, employee_id }) => {
          const entry = entries[id];
          return (
            <li key={id}>
              {/* The whole row is the label, so the tap target is large. */}
              <label className="flex min-h-14 cursor-pointer touch-manipulation items-center gap-3 px-4 py-2">
                <input
                  type="checkbox"
                  className="size-6 shrink-0 accent-good"
                  checked={entry.attended}
                  onChange={(event) => void save(id, event.currentTarget.checked)}
                />
                <span className="min-w-0 flex-1 break-words">
                  <span className="font-medium">{full_name}</span>
                  {employee_id && <span className="block text-sm text-muted">{employee_id}</span>}
                </span>
                <span aria-hidden="true" className="shrink-0 text-right text-sm">
                  <span className={`block ${entry.attended ? "font-bold text-good" : "text-muted"}`}>
                    {entry.attended ? "Attended" : "Missed"}
                  </span>
                  {entry.save === "saving" && <span className="block text-muted">Saving…</span>}
                  {entry.save === "saved" && <span className="block text-muted">✓ Saved</span>}
                </span>
              </label>
              {entry.save === "failed" && (
                <p className="flex items-center justify-between gap-3 px-4 pb-3 text-sm font-medium text-danger">
                  ! Not saved
                  <button
                    type="button"
                    aria-label={`Retry saving ${full_name}`}
                    className={buttonClass("danger")}
                    onClick={() => void save(id, entry.attended)}
                  >
                    Retry
                  </button>
                </p>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
