"use client";

import { useState } from "react";
import { addDays, formatWeek } from "@/lib/dates";
import type { ReportGroup } from "@/lib/report";

const MAX_WEEKS = 52;

/** Adds the weeks without meetings, so distance along the chart is time. */
function everyWeek(weeks: ReportGroup[]) {
  const percents = new Map(weeks.map(({ key, percent }) => [key, percent]));
  const all: { start: string; percent: number | null }[] = [];
  const last = weeks[weeks.length - 1].key;
  for (let start = weeks[0].key; start <= last; start = addDays(start, 7)) {
    all.push({ start, percent: percents.get(start) ?? null });
  }
  return all.slice(-MAX_WEEKS);
}

/**
 * Attendance in each week as a line, broken where no meeting was held. The
 * Weekly table has the same numbers, so the plot is hidden from screen readers.
 */
export function WeeklyChart({ weeks, threshold }: { weeks: ReportGroup[]; threshold?: number }) {
  const all = everyWeek(weeks);
  const [chosen, setChosen] = useState<string | null>(null);
  const shown = all.find(({ start }) => start === chosen) ?? all[all.length - 1];
  const x = (index: number) => ((index + 0.5) / all.length) * 100;
  const path = all
    .map(({ percent }, index) => {
      if (percent === null) return "";
      const joined = index > 0 && all[index - 1].percent !== null;
      return `${joined ? "L" : "M"}${x(index)} ${100 - percent}`;
    })
    .join(" ");

  return (
    <figure className="space-y-2">
      <figcaption className="text-base font-medium">Weekly attendance</figcaption>
      <p className="text-xs text-muted-foreground">
        {formatWeek(shown.start)}: {shown.percent === null ? "no attendance" : `${shown.percent}%`}
      </p>
      <div aria-hidden="true" className="grid grid-cols-[auto_1fr] gap-x-2 py-2 text-xs text-muted-foreground">
        <div className="relative h-36 w-8">
          {[100, 50, 0].map((tick) => (
            <span key={tick} className="absolute right-0 translate-y-1/2" style={{ bottom: `${tick}%` }}>
              {tick}%
            </span>
          ))}
        </div>
        <div className="relative h-36 border-b border-border" onPointerLeave={() => setChosen(null)}>
          {[100, 50].map((tick) => (
            <div key={tick} className="absolute inset-x-0 border-t border-row-line" style={{ bottom: `${tick}%` }} />
          ))}
          {threshold !== undefined && (
            <div
              className="absolute inset-x-0 border-t border-dashed border-status-neutral"
              style={{ bottom: `${threshold}%` }}
            />
          )}
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible">
            <path d={path} fill="none" strokeWidth={1.5} vectorEffect="non-scaling-stroke" className="stroke-primary" />
          </svg>
          {shown.percent !== null && (
            <span
              className="absolute size-2 -translate-x-1/2 translate-y-1/2 rounded-full bg-primary"
              style={{ left: `${x(all.findIndex(({ start }) => start === shown.start))}%`, bottom: `${shown.percent}%` }}
            />
          )}
          <div className="absolute inset-0 flex">
            {all.map(({ start }) => (
              // The whole height reacts, so a point is easy to hit.
              <div
                key={start}
                className="flex-1"
                onPointerEnter={() => setChosen(start)}
                onPointerDown={() => setChosen(start)}
              />
            ))}
          </div>
        </div>
        <div className="col-start-2 flex justify-between pt-2">
          <span>{formatWeek(all[0].start)}</span>
          {all.length > 1 && <span className="text-right">{formatWeek(all[all.length - 1].start)}</span>}
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        The teal line is the attendance rate each week.{" "}
        {threshold !== undefined && `The dashed line is the project threshold, ${threshold}%. `}
        {all.length === MAX_WEEKS && `Showing the latest ${MAX_WEEKS} weeks.`}
      </p>
    </figure>
  );
}
