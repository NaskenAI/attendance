"use client";

import { cn } from "cn";
import { useState } from "react";
import { formatDay, formatWeekday } from "@/lib/dates";
import { daysIn, formatMinutes, type Range, type Series, type Slice } from "@/lib/time";

const fills = ["bg-status-neutral", "bg-chart-1", "bg-chart-2", "bg-chart-3", "bg-chart-4", "bg-chart-5", "bg-chart-6", "bg-chart-7"];
const OTHER = "Everything else";

/** Hours to mark on the side: the top one is the first round number that fits every day. */
function ticksFor(minutes: number) {
  const step = [1, 2, 3, 4, 6, 8, 12, 24, 48, 96].find((hours) => hours * 4 * 60 >= minutes) ?? Math.ceil(minutes / 240);
  return [4, 3, 2, 1, 0].map((count) => count * step);
}

/** The colour of a series beside its name. */
export function Swatch({ colour }: { colour: number }) {
  return <span aria-hidden="true" className={cn("inline-block size-2.5 shrink-0 rounded-mark", fills[colour])} />;
}

/**
 * Time on each day as a bar, stacked by what it counted against. The table
 * below it has the totals, so the plot is hidden from screen readers.
 */
export function TimeChart({ range, slices, series }: { range: Range; slices: Slice[]; series: Series[] }) {
  const [chosen, setChosen] = useState<string>();
  const days = daysIn(range);
  const colours = new Map(series.map(({ key, colour }) => [key, colour]));
  const inRange = slices.filter(({ day, minutes }) => day >= range.from && day <= range.to && minutes > 0);
  const used = new Set(inRange.map(({ key }) => key));
  const shown = [
    ...series.filter(({ key, colour }) => colour > 0 && used.has(key)),
    ...(series.some(({ key, colour }) => colour === 0 && used.has(key)) ? [{ key: OTHER, name: OTHER, colour: 0 }] : []),
  ];
  const byDay = new Map<string, number[]>();
  for (const { day, minutes, key } of inRange) {
    const parts = byDay.get(day) ?? fills.map(() => 0);
    parts[colours.get(key) ?? 0] += minutes;
    byDay.set(day, parts);
  }
  const total = (day: string) => (byDay.get(day) ?? []).reduce((sum, minutes) => sum + minutes, 0);
  const ticks = ticksFor(Math.max(0, ...days.map(total)));
  const top = ticks[0] * 60;
  const current = chosen && byDay.has(chosen) ? chosen : undefined;
  // The order of the stack from the bottom up, with everything else on top.
  const order = [1, 2, 3, 4, 5, 6, 7, 0];

  return (
    <figure className="space-y-2">
      <figcaption className="text-base font-medium">Time each day</figcaption>
      <p className="min-h-4 text-xs text-muted-foreground" aria-hidden="true">
        {current
          ? `${formatWeekday(current)}: ${formatMinutes(total(current))}. ${shown
              .filter(({ colour }) => byDay.get(current)![colour] > 0)
              .map(({ name, colour }) => `${name} ${formatMinutes(byDay.get(current)![colour])}`)
              .join(", ")}`
          : "Point at a day, or tap it, to see its time."}
      </p>
      <div aria-hidden="true" className="grid grid-cols-[auto_1fr] gap-x-2 py-2 text-xs text-muted-foreground">
        <div className="relative h-40 w-8">
          {ticks.map((tick) => (
            <span key={tick} className="absolute right-0 translate-y-1/2" style={{ bottom: `${(tick * 6000) / top}%` }}>
              {tick} h
            </span>
          ))}
        </div>
        {/* A long range scrolls in its own box, so that a bar never gets too thin to see. */}
        <div className="relative -my-2 overflow-x-auto overflow-y-hidden py-2" onPointerLeave={() => setChosen(undefined)}>
          <div style={{ minWidth: `${days.length * 8}px` }}>
            <div className="relative h-40 border-b border-border">
              {ticks.slice(0, -1).map((tick) => (
                <div key={tick} className="absolute inset-x-0 border-t border-row-line" style={{ bottom: `${(tick * 6000) / top}%` }} />
              ))}
              <div className="absolute inset-0 flex">
                {days.map((day) => {
                  const parts = byDay.get(day);
                  return (
                    // The whole height reacts, so a short bar is easy to hit.
                    <div
                      key={day}
                      className={cn("flex min-w-0 flex-1 flex-col-reverse items-center gap-px px-px", current === day && "bg-muted")}
                      onPointerEnter={() => setChosen(day)}
                      onPointerDown={() => setChosen(day)}
                    >
                      {parts &&
                        order
                          .filter((colour) => parts[colour] > 0)
                          .map((colour) => (
                            <div
                              key={colour}
                              className={cn("w-full max-w-6 last:rounded-t-mark", fills[colour])}
                              style={{ height: `${(parts[colour] * 100) / top}%` }}
                            />
                          ))}
                    </div>
                  );
                })}
              </div>
            </div>
            <div className="flex justify-between gap-4 pt-2">
              <span>{formatDay(days[0])}</span>
              {days.length > 1 && <span className="text-right">{formatDay(days[days.length - 1])}</span>}
            </div>
          </div>
        </div>
      </div>
      {shown.length > 1 && (
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
          {shown.map(({ key, name, colour }) => (
            <li key={key} className="flex min-w-0 items-center gap-2">
              <Swatch colour={colour} />
              <span className="min-w-0 break-words">{name}</span>
            </li>
          ))}
        </ul>
      )}
    </figure>
  );
}
