"use client";

import { cn } from "cn";
import { CalendarCheck, CalendarDays, Clock, Coffee, FileText, ListTodo, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import { PersonAvatar } from "@/components/person";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { linkIn } from "@/lib/calendar";
import { formatWeekday } from "@/lib/dates";
import { formatClock, timeOf } from "@/lib/time";
import { itemsOn, kinds, ME, placeOnDay, statusOf, titleOf, weekDays, whenOf, type Item, type Kind, type Lane } from "@/lib/timeline";

const icons: Record<Kind, LucideIcon> = { time: Clock, to_do: ListTodo, event: CalendarDays, meeting: CalendarCheck, report: FileText };
/** The width of a day, so that an hour is wide enough to read. The board scrolls in its own box. */
const HOUR = 64;
const ROW = 36;

const isOver = ({ status }: Item) => status === "done" || status === "cancelled";

export function ItemButton({ item, onOpen, style, className, time }: { item: Item; onOpen: (item: Item) => void; style?: CSSProperties; className?: string; time?: string }) {
  const Icon = item.status === "break" ? Coffee : icons[item.kind];
  const status = statusOf(item);
  return (
    <button
      type="button"
      onClick={() => onOpen(item)}
      aria-label={[titleOf(item), whenOf(item), status].filter(Boolean).join(", ")}
      style={style}
      className={cn(
        "flex min-h-8 min-w-0 cursor-pointer items-center gap-2 overflow-hidden rounded-md border bg-card px-2 py-1 text-left text-xs hover:bg-muted focus-visible:-outline-offset-2",
        (item.status === "break" || item.status === "busy") && "border-dashed text-muted-foreground",
        className,
      )}
    >
      <Icon aria-hidden="true" className={cn("size-3.5 shrink-0", item.status === "break" ? "text-muted-foreground" : "text-primary")} />
      <span className={cn("min-w-0 truncate", isOver(item) && "text-muted-foreground line-through")}>
        {time && <span className="text-muted-foreground">{time} </span>}
        {titleOf(item)}
      </span>
    </button>
  );
}

/** A box that scrolls sideways, with the names of the lanes staying in view. */
function Board({ box, label, children }: { box: RefObject<HTMLDivElement | null>; label: string; children: ReactNode }) {
  return (
    <div ref={box} role="region" aria-label={label} tabIndex={0} className="relative overflow-x-auto rounded-lg border bg-card">
      {children}
    </div>
  );
}

function LaneName({ lane }: { lane: Lane }) {
  return (
    <h3 className="sticky left-0 z-10 flex w-fit items-center gap-2 bg-card px-3 pt-3 pb-1 font-medium">
      {lane.id !== ME && <PersonAvatar name={lane.name} className="size-6" />}
      {lane.name}
    </h3>
  );
}

/** What the viewer may know about an item. `actions` are for its owner, such as Edit. */
export function ItemDetails({ item, onClose, actions }: { item: Item | undefined; onClose: () => void; actions?: ReactNode }) {
  const place = item?.location;
  const link = linkIn(place ?? null);
  const rows = item && [
    ["When", whenOf(item)],
    ["Kind", item.status === "break" ? "Break" : kinds[item.kind]],
    ["Person", item.person],
    ["Project", item.project],
    ["Status", item.status === "break" ? null : statusOf(item)],
    [item.kind === "time" ? "Note" : "Notes", item.note],
  ].filter((row): row is [string, string] => Boolean(row[1]));
  return (
    <Dialog open={Boolean(item)} onOpenChange={(open) => !open && onClose()}>
      {item && (
        <DialogContent aria-describedby={undefined}>
          <DialogTitle>{titleOf(item)}</DialogTitle>
          <dl className="space-y-3">
            {rows!.map(([label, value]) => (
              <div key={label}>
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="break-words whitespace-pre-line">{value}</dd>
              </div>
            ))}
          </dl>
          {place && (
            <div>
              <p className="text-xs text-muted-foreground">{link ? "Link" : "Location"}</p>
              {link ? (
                <a href={link} target="_blank" rel="noopener noreferrer" className="break-all text-primary underline-offset-4 hover:underline">
                  {link}
                </a>
              ) : (
                <p className="break-words whitespace-pre-line">{place}</p>
              )}
            </div>
          )}
          {item.status === "busy" && <p className="text-muted-foreground">They share only that they are busy.</p>}
          {(item.link || actions) && (
            <div className="flex flex-wrap justify-end gap-2">
              {item.link && (
                <Button asChild variant="outline">
                  <Link href={item.link}>Open</Link>
                </Button>
              )}
              {actions}
            </div>
          )}
        </DialogContent>
      )}
    </Dialog>
  );
}

type ViewProps = { now: string; lanes: Lane[]; onOpen: (item: Item) => void };

export function DayView({ day, now, lanes, onOpen: open }: ViewProps & { day: string }) {
  const box = useRef<HTMLDivElement>(null);
  const isToday = now.slice(0, 10) === day;
  const minuteNow = Number(now.slice(11, 13)) * 60 + Number(now.slice(14, 16));
  const placed = lanes.map((lane) => ({ lane, blocks: placeOnDay(lane.items, day, now), whole: itemsOn(lane.items, day, now).filter(({ start }) => !start) }));
  const first = Math.min(...placed.flatMap(({ blocks }) => blocks.map(({ start }) => start)), isToday ? minuteNow : 1440, 9 * 60);
  // Opens at the start of the day's first item, and not at midnight.
  useLayoutEffect(() => {
    if (box.current) box.current.scrollLeft = Math.max(0, (first / 60 - 0.5) * HOUR);
  }, [first]);
  const at = (minutes: number) => `${(minutes / 1440) * 100}%`;

  return (
    <Board box={box} label="Day">
        <div className="relative" style={{ width: 24 * HOUR }}>
          <div aria-hidden="true" className="relative h-8 border-b text-xs text-muted-foreground">
            {Array.from({ length: 24 }, (_, hour) => (
              <span key={hour} className="absolute top-2 pl-1" style={{ left: at(hour * 60) }}>
                {formatClock(hour * 60).replace(":00", "")}
              </span>
            ))}
          </div>
          <div aria-hidden="true" className="absolute inset-x-0 top-8 bottom-0">
            {Array.from({ length: 23 }, (_, hour) => (
              <div key={hour} className="absolute inset-y-0 border-l border-row-line" style={{ left: at((hour + 1) * 60) }} />
            ))}
            {isToday && <div className="absolute inset-y-0 border-l-2 border-primary" style={{ left: at(minuteNow) }} />}
          </div>
          {placed.map(({ lane, blocks, whole }) => (
            <section key={lane.id} aria-label={lane.name} className="relative border-b border-row-line pb-3 last:border-b-0">
              <LaneName lane={lane} />
              {whole.length > 0 && (
                <div className="sticky left-0 flex w-fit max-w-[min(48rem,calc(100vw-2.5rem))] flex-wrap gap-1 px-3 pb-1">
                  {whole.map((item) => (
                    <ItemButton key={item.id} item={item} onOpen={open} className="max-w-full" />
                  ))}
                </div>
              )}
              <div className="relative" style={{ height: Math.max(0, ...blocks.map(({ row }) => row + 1)) * ROW }}>
                {blocks.map(({ item, row, start, width }) => (
                  <ItemButton key={item.id} item={item} onOpen={open} className="absolute" style={{ left: at(start), width: at(width), top: row * ROW }} />
                ))}
              </div>
              {blocks.length + whole.length === 0 && <p className="sticky left-0 w-fit px-3 text-muted-foreground">Nothing on this day</p>}
            </section>
          ))}
        </div>
    </Board>
  );
}

export function WeekView({ date, now, lanes, onOpen: open }: ViewProps & { date: string }) {
  const today = now.slice(0, 10);
  const box = useRef<HTMLDivElement>(null);
  const days = weekDays(date);
  // On a phone the week is wider than the screen, so it opens at today.
  useLayoutEffect(() => {
    const board = box.current;
    const index = days.indexOf(today);
    if (board && index > 0) board.scrollLeft = (board.scrollWidth / 7) * index - 8;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the week opens
  }, []);
  return (
    <Board box={box} label="Week">
        <div className="min-w-[66rem]">
          <div aria-hidden="true" className="grid grid-cols-7 border-b text-xs text-muted-foreground">
            {days.map((day) => (
              <span key={day} className={cn("px-2 py-2", day === today && "font-medium text-primary")}>
                {formatWeekday(day)}
              </span>
            ))}
          </div>
          {lanes.map((lane) => (
            <section key={lane.id} aria-label={lane.name} className="border-b border-row-line last:border-b-0">
              <LaneName lane={lane} />
              <div className="grid grid-cols-7 pb-3">
                {days.map((day) => (
                  <ul key={day} aria-label={formatWeekday(day)} className="min-w-0 space-y-1 border-l border-row-line px-1 first:border-l-0">
                    {itemsOn(lane.items, day, now).map((item) => (
                      <li key={item.id} className="min-w-0">
                        <ItemButton
                          item={item}
                          onOpen={open}
                          className="w-full"
                          time={item.start ? (item.start.slice(0, 10) === day ? timeOf(item.start) : `To ${timeOf(item.end ?? now)}`) : undefined}
                        />
                      </li>
                    ))}
                  </ul>
                ))}
              </div>
            </section>
          ))}
        </div>
    </Board>
  );
}

/** The timeline's own board, with the details of whatever is clicked. */
export function TimelineView({ view, date, now, lanes }: { view: "day" | "week"; date: string; now: string; lanes: Lane[] }) {
  const [opened, setOpened] = useState<Item>();
  return (
    <>
      {view === "day" ? <DayView day={date} now={now} lanes={lanes} onOpen={setOpened} /> : <WeekView date={date} now={now} lanes={lanes} onOpen={setOpened} />}
      <ItemDetails item={opened} onClose={() => setOpened(undefined)} />
    </>
  );
}
