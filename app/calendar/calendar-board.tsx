"use client";

import { cn } from "cn";
import Link from "next/link";
import { useState } from "react";
import { DayView, ItemButton, ItemDetails, WeekView } from "@/app/calendar/_team/board";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { FormDialog } from "@/components/form-dialog";
import { Button } from "@/components/ui/button";
import { withParams } from "@/lib/addresses";
import { monthDays, type CalendarChoice } from "@/lib/calendar";
import { formatWeekday } from "@/lib/dates";
import { timeOf } from "@/lib/time";
import { itemsOn, toLanes, type Item } from "@/lib/timeline";
import { deleteEvent } from "./actions";
import { EventForm, timesOf, type EventFormProps } from "./event-form";

/** More than this in one day and the rest waits on the day's own page. */
const SHOWN = 4;

function MonthView({ date, now, items, onOpen, base }: { date: string; now: string; items: Item[]; onOpen: (item: Item) => void; base: string }) {
  const today = now.slice(0, 10);
  const days = monthDays(date);
  const dayLink = (day: string) => withParams(base, { view: "day", date: day });
  return (
    <div role="region" aria-label="Month" className="rounded-lg border bg-card">
      <div aria-hidden="true" className="grid grid-cols-7 border-b text-xs text-muted-foreground">
        {days.slice(0, 7).map((day) => (
          <span key={day} className="px-2 py-2">
            {formatWeekday(day).split(" ")[0]}
          </span>
        ))}
      </div>
      <ol className="grid grid-cols-7">
        {days.map((day, index) => {
          const list = itemsOn(items, day, now);
          const outside = day.slice(0, 7) !== date.slice(0, 7);
          const number = Number(day.slice(8));
          return (
            <li
              key={day}
              aria-label={formatWeekday(day)}
              className={cn("relative min-h-14 min-w-0 space-y-1 border-row-line p-1 sm:min-h-28", index % 7 > 0 && "border-l", index >= 7 && "border-t", outside && "bg-muted")}
            >
              <Link
                href={dayLink(day)}
                aria-label={`${formatWeekday(day)}, ${list.length === 1 ? "1 item" : `${list.length} items`}`}
                className={cn(
                  // On a phone the whole day opens, because there is no room for names.
                  "flex min-h-7 w-fit min-w-7 items-center justify-center rounded-md text-xs hover:bg-muted max-sm:before:absolute max-sm:before:inset-0",
                  day === today ? "bg-primary font-medium text-primary-foreground hover:bg-primary" : outside && "text-muted-foreground",
                )}
              >
                {number}
              </Link>
              {list.length > 0 && <span className="block px-2 text-xs text-primary sm:hidden" aria-hidden="true">{list.length}</span>}
              <ul className="hidden space-y-1 sm:block">
                {list.slice(0, list.length > SHOWN ? SHOWN - 1 : SHOWN).map((item) => (
                  <li key={item.id}>
                    <ItemButton item={item} onOpen={onOpen} className="w-full" time={item.start?.startsWith(day) ? timeOf(item.start) : undefined} />
                  </li>
                ))}
                {list.length > SHOWN && (
                  <li>
                    <Link href={dayLink(day)} className="inline-flex min-h-6 items-center px-2 text-xs text-muted-foreground hover:text-foreground hover:underline">
                      {list.length - SHOWN + 1} more
                    </Link>
                  </li>
                )}
              </ul>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** base is the page the calendar is on: /calendar, or an employee's project tab. */
export function CalendarBoard({ choice, now, items, form, base = "/calendar" }: { choice: CalendarChoice; now: string; items: Item[]; form: EventFormProps; base?: string }) {
  const [opened, setOpened] = useState<Item>();
  const [editing, setEditing] = useState<Item>();
  const lanes = toLanes(items, {});
  return (
    <>
      {choice.view === "month" ? (
        <MonthView date={choice.date} now={now} items={items} onOpen={setOpened} base={base} />
      ) : choice.view === "week" ? (
        <WeekView date={choice.date} now={now} lanes={lanes} onOpen={setOpened} />
      ) : (
        <DayView day={choice.date} now={now} lanes={lanes} onOpen={setOpened} />
      )}
      <ItemDetails
        item={opened}
        onClose={() => setOpened(undefined)}
        actions={
          opened?.event && (
            <>
              <ConfirmDialog
                trigger={<Button variant="outline">Delete</Button>}
                title="Delete this event?"
                description="You can't bring it back."
                confirmLabel="Delete event"
                pendingLabel="Deleting…"
                destructive
                done="Event deleted"
                action={async () => {
                  const result = await deleteEvent(opened.event!.id);
                  if (!result.message) setOpened(undefined);
                  return result;
                }}
              />
              <Button
                onClick={() => {
                  setEditing(opened);
                  setOpened(undefined);
                }}
              >
                Edit
              </Button>
            </>
          )
        }
      />
      <FormDialog title="Edit event" open={Boolean(editing)} onOpenChange={(open) => !open && setEditing(undefined)}>
        {(close) => editing && <EventForm {...form} item={editing} times={timesOf(editing)} onDone={close} />}
      </FormDialog>
    </>
  );
}
