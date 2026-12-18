"use client";

import { cn } from "cn";
import { useCallback, useEffect, useRef, useState } from "react";
import { ListHint } from "@/components/field";
import { PersonAvatar } from "@/components/person";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import type { ChecklistEmployee } from "@/lib/report";
import { send } from "@/lib/send";

type Entry = { attended: boolean; save: "idle" | "saving" | "saved" | "failed" };

const REFRESH_MS = 15_000;

type Props = {
  meetingId: string;
  employees: ChecklistEmployee[];
  /** Marked as done, so anyone not ticked has missed it. */
  finished: boolean;
  /** Shows who attended, without a way to change it. */
  readOnly?: boolean;
  /** The viewer's own employee records, which they cannot mark. */
  own?: string[];
};

export function AttendanceChecklist({ meetingId, employees, finished, readOnly = false, own = [] }: Props) {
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

  /** Shows ticks other people have made, without touching unsaved ones here. */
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
  const toMark = employees.filter(({ id }) => !own.includes(id) && !entries[id].attended).length;

  return (
    <section aria-label="Attendance" className="space-y-3">
      {/* Stays in view while a long list scrolls. */}
      <div className="sticky top-0 z-10 space-y-2 bg-background py-2">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <p role="status">
            {attended} attended, {missed} missed, {employees.length} expected.
          </p>
          {!readOnly && (
            <Button variant="outline" disabled={marking || toMark === 0} onClick={markEveryone}>
              {marking ? "Marking…" : toMark === 0 ? (missed === 0 ? "Everyone attended" : "Everyone else attended") : "Mark everyone attended"}
            </Button>
          )}
        </div>
        {failed.length > 0 && (
          <div role="alert" className="flex flex-wrap items-center gap-3 text-destructive">
            {failed.length} not saved. Check your connection.
            <Button variant="outline" onClick={() => failed.forEach(({ id }) => void save(id, entries[id].attended))}>
              Retry all
            </Button>
          </div>
        )}
        <p aria-live="polite" className="text-destructive empty:hidden">
          {markingFailed && "Not everyone was marked. Try again."}
        </p>
      </div>

      <ListHint id="attended" text="Ticked means they attended. It saves as soon as you tick." />
      <ul className="divide-y divide-row-line rounded-lg border bg-card">
        {employees.map(({ id, full_name, employee_id }) => {
          const entry = entries[id];
          const locked = readOnly || own.includes(id);
          return (
            <li key={id}>
              {/* The whole row is the label, so the tap target is large. */}
              <label className={cn("flex min-h-12 items-center gap-3 px-4 py-2", !locked && "cursor-pointer touch-manipulation hover:bg-muted")}>
                <Checkbox aria-describedby="attended-help" checked={entry.attended} disabled={locked} onCheckedChange={(checked) => void save(id, checked === true)} />
                <PersonAvatar name={full_name} />
                <span className="min-w-0 flex-1 break-words">
                  {full_name}
                  {employee_id && <span className="block text-xs text-muted-foreground">{employee_id}</span>}
                  {own.includes(id) && !readOnly && (
                    <span className="block text-xs text-muted-foreground">This is you. Only a manager can mark you.</span>
                  )}
                </span>
                <span aria-hidden="true" className="flex shrink-0 items-baseline gap-3">
                  {entry.save === "saving" && <span className="text-xs text-muted-foreground">Saving…</span>}
                  {entry.save === "saved" && <span className="text-xs text-muted-foreground">Saved</span>}
                  {entry.attended ? (
                    <span className="font-medium text-primary">Attended</span>
                  ) : (
                    finished && <span className="text-destructive">Missed</span>
                  )}
                </span>
              </label>
              {entry.save === "failed" && (
                <p className="flex items-center justify-between gap-3 px-4 pb-3 text-destructive">
                  Not saved
                  <Button
                    variant="outline"
                    aria-label={`Retry saving ${full_name}`}
                    onClick={() => void save(id, entry.attended)}
                  >
                    Retry
                  </Button>
                </p>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
