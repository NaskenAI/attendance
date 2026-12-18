"use client";

import { useState, useTransition } from "react";
import { saveEntries } from "@/app/time/actions";
import { Field, SelectField } from "@/components/field";
import { Button } from "@/components/ui/button";
import { notify } from "@/components/ui/sonner";
import { BREAK, formatMinutes, targetKey, targetOptions, type MyEntry, type TimeOptions } from "@/lib/time";

type Row = { key: string; id?: string; source?: string; target: string; start: string; end: string; note: string };

const asRow = (entry: MyEntry): Row => ({
  key: entry.id,
  id: entry.id,
  target: targetKey(entry),
  start: entry.start,
  end: entry.end ?? "",
  note: entry.note ?? "",
});

// These times have no timezone, so they are counted as if they were in UTC.
const toTime = (local: string) => Date.parse(`${local}:00Z`);
const minutesIn = ({ start, end }: Row) => (toTime(end) - toTime(start)) / 60_000;

type Props = {
  /** The entries to change. With none, one is added. */
  entries?: MyEntry[];
  options: TimeOptions;
  /** For a new entry: its start and end, such as "2026-12-16T09:00". */
  initial?: { start: string; end: string };
  /** Lets an entry be cut in two. */
  split?: boolean;
  onDone: () => void;
};

/** Adds one entry, or changes some, and saves them together. */
export function EntriesForm({ entries = [], options, initial, split, onDone }: Props) {
  const [rows, setRows] = useState<Row[]>(() => {
    const own = entries.filter(({ end }) => end !== null).map(asRow);
    return own.length > 0 ? own : [{ key: "new", target: "", start: initial?.start ?? "", end: initial?.end ?? "", note: "" }];
  });
  const [problem, setProblem] = useState<string>();
  const [pending, startTransition] = useTransition();
  const before = new Map(entries.map((entry) => [entry.id, JSON.stringify(asRow(entry))]));
  const isChanged = (row: Row) => !row.id || before.get(row.id) !== JSON.stringify(row);
  const choices = [...targetOptions(options), { value: BREAK, label: "Break" }];

  /** Moves the line between two parts that touch, so that neither a gap nor an overlap appears. */
  const change = (index: number, next: Partial<Row>) =>
    setRows((all) =>
      all.map((row, at) => {
        if (at === index) return { ...row, ...next };
        if (next.end && at === index + 1 && row.start === all[index].end && next.end < row.end) return { ...row, start: next.end };
        if (next.start && at === index - 1 && row.end === all[index].start && next.start > row.start) return { ...row, end: next.start };
        return row;
      }),
    );
  const cut = (index: number) =>
    setRows((all) => {
      const row = all[index];
      const middle = new Date(toTime(row.start) + Math.floor(minutesIn(row) / 2) * 60_000).toISOString().slice(0, 16);
      const part = { key: crypto.randomUUID(), source: row.id ?? row.source, target: row.target, start: middle, end: row.end, note: "" };
      return [...all.slice(0, index), { ...row, end: middle }, part, ...all.slice(index + 1)];
    });
  const join = (index: number) =>
    setRows((all) => all.filter((_, at) => at !== index).map((row, at) => (at === index - 1 ? { ...row, end: all[index].end } : row)));

  const submit = () => {
    const changed = rows.filter(isChanged);
    if (changed.length === 0) return onDone();
    startTransition(async () => {
      const { error } = await saveEntries(changed.map(({ id, source, target, start, end, note }) => ({ id, source, target, start, end, note })));
      if (error) return setProblem(error);
      notify(entries.length > 0 ? "Time saved" : "Time added");
      onDone();
    });
  };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
      className="space-y-4"
    >
      <ol className="divide-y divide-row-line">
        {rows.map((row, index) => {
          const id = `entry-${index}`;
          const minutes = minutesIn(row);
          return (
            <li key={row.key} className="space-y-3 py-4 first:pt-0" aria-label={rows.length > 1 ? `Part ${index + 1}` : undefined}>
              <SelectField help="The project or label the time counts toward."
                id={`${id}-target`}
                label="Worked on"
                placeholder="Choose a project or label"
                value={row.target}
                onValueChange={(target) => change(index, { target })}
                options={[
                  ...choices,
                  ...(row.target && !choices.some(({ value }) => value === row.target) ? [{ value: row.target, label: "Earlier project or label" }] : []),
                ]}
              />
              <div className="grid gap-3 sm:grid-cols-2">
                <Field help="When you started, in your own time zone." id={`${id}-start`} name="start" label="Start" type="datetime-local" required value={row.start} onChange={({ target }) => change(index, { start: target.value })} />
                <Field help="When you stopped, in your own time zone."
                  id={`${id}-end`}
                  name="end"
                  label="End"
                  type="datetime-local"
                  required
                  value={row.end}
                  onChange={({ target }) => change(index, { end: target.value })}
                />
              </div>
              {row.target !== BREAK && (
                <Field help="Optional. A few words on what you did." id={`${id}-note`} name="note" label="What I did (optional)" maxLength={500} value={row.note} onChange={({ target }) => change(index, { note: target.value })} />
              )}
              <div className="flex min-h-9 flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-muted-foreground">{minutes > 0 ? formatMinutes(minutes) : ""}</span>
                {split && (
                  <span className="flex gap-2">
                    {row.source && !row.id && index > 0 && (
                      <Button variant="ghost" onClick={() => join(index)}>
                        Join with the part above
                      </Button>
                    )}
                    <Button variant="ghost" disabled={!(minutes >= 2)} onClick={() => cut(index)}>
                      Split in two
                    </Button>
                  </span>
                )}
              </div>
            </li>
          );
        })}
      </ol>
      <p aria-live="polite" className="text-destructive empty:hidden">
        {problem}
      </p>
      <div className="flex justify-end">
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : "Save"}
        </Button>
      </div>
    </form>
  );
}
