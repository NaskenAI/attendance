"use client";

import { Coffee, NotebookPen, Play, Square } from "lucide-react";
import { useRouter } from "next/navigation";
import { createContext, use, useActionState, useEffect, useState, useTransition, type ReactNode } from "react";
import { answerForgotten, clockIn, clockOut, endBreak, saveClockNote, startBreak, switchWork } from "@/app/time/actions";
import { SubmitButton } from "@/components/button";
import { IconButton } from "@/components/icon-button";
import { Field, FormMessage, SelectField } from "@/components/field";
import { FormDialog, thenDone } from "@/components/form-dialog";
import { LabelForm } from "@/components/label-form";
import { Status } from "@/components/status";
import { EntriesForm } from "@/components/time-entries-form";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { notify, notifyProblem } from "@/components/ui/sonner";
import { formatDay, zoneName } from "@/lib/dates";
import { formatMinutes, targetKey, targetOptions, timeOf, type Clock, type MyEntry } from "@/lib/time";

const NEW_LABEL = "new";
/** Reads the clock again when someone comes back to the page after this long, or leaves it open. */
const STALE_MINUTES = 5;

type Act = (action: () => Promise<{ error?: string } | void>) => void;
type Value = {
  clock: Clock;
  /** Worked today, up to this minute. */
  worked: number;
  target: string;
  setTarget: (target: string) => void;
  busy: boolean;
  act: Act;
  review: (entries: MyEntry[]) => void;
  ask: () => void;
};
const ClockContext = createContext<Value | null>(null);

/** Whole minutes since this reading of the clock arrived. */
function useElapsed(clock: Clock) {
  const router = useRouter();
  const [tick, setTick] = useState({ clock, minutes: 0 });
  useEffect(() => {
    const loaded = Date.now();
    const update = () => {
      const minutes = Math.floor((Date.now() - loaded) / 60_000);
      setTick((last) => (last.clock === clock && last.minutes === minutes ? last : { clock, minutes }));
      if (minutes >= STALE_MINUTES && document.visibilityState === "visible") router.refresh();
    };
    const timer = setInterval(update, 20_000);
    document.addEventListener("visibilitychange", update);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, [clock, router]);
  return tick.clock === clock ? tick.minutes : 0;
}

/** Holds what the clock controls on a page share, and the dialogs they open. */
export function ClockProvider({ clock, children }: { clock: Clock; children: ReactNode }) {
  const { running } = clock;
  const elapsed = useElapsed(clock);
  const [busy, startTransition] = useTransition();
  const [reviewed, review] = useState<MyEntry[]>();
  const [later, setLater] = useState<string>();
  const [addingLabel, setAddingLabel] = useState(false);

  const keys = [...clock.projects.map(({ id }) => `project:${id}`), ...clock.labels.map(({ id }) => `label:${id}`)];
  const current = running?.kind === "work" ? targetKey(running) : clock.last ? targetKey(clock.last) : undefined;
  const [chosen, setChosen] = useState<{ clock: Clock; target: string }>();
  const usual = current && (running?.kind === "work" || keys.includes(current)) ? current : keys.length === 1 ? keys[0] : "";
  // A choice counts until the clock has been read again, except one that has not been used yet.
  const target = chosen && (chosen.clock === clock || running?.kind !== "work") ? chosen.target : usual;

  const act: Act = (action) =>
    startTransition(async () => {
      const result = await action();
      if (result?.error) notifyProblem(result.error);
    });
  const setTarget = (next: string) => {
    if (next === NEW_LABEL) return setAddingLabel(true);
    setChosen({ clock, target: next });
    if (running?.kind === "work" && next !== current) act(() => switchWork(next));
  };
  const forgotten = Boolean(running?.forgotten);
  const value: Value = {
    clock,
    worked: clock.worked_today + (running?.kind === "work" && !forgotten ? elapsed : 0),
    target,
    setTarget,
    busy,
    act,
    review,
    ask: () => setLater(undefined),
  };

  return (
    <ClockContext value={value}>
      {children}
      {running && (
        <FormDialog
          open={forgotten && later !== running.shift_started}
          onOpenChange={(open) => !open && setLater(running.shift_started)}
          title="When did you stop working?"
          description={`You clocked in at ${timeOf(running.shift_started)} on ${formatDay(running.shift_started.slice(0, 10))} and didn't clock out. Time after you stopped isn't counted.`}
        >
          {(close) => <ForgottenForm clock={clock} onDone={close} />}
        </FormDialog>
      )}
      <FormDialog
        open={Boolean(reviewed)}
        onOpenChange={(open) => !open && review(undefined)}
        title="You're clocked out"
        description="Check today's time. You can change what each part counts against, its times and its note."
      >
        {(close) => <EntriesForm entries={reviewed ?? []} options={clock} onDone={close} split />}
      </FormDialog>
      <FormDialog open={addingLabel} onOpenChange={setAddingLabel} title="New label" description="Only you see your labels, such as “Planning” or “Calls”.">
        {(close) => (
          <LabelForm
            onDone={(id) => {
              close();
              if (id) setTarget(`label:${id}`);
            }}
          />
        )}
      </FormDialog>
    </ClockContext>
  );
}

function ForgottenForm({ clock, onDone }: { clock: Clock; onDone: () => void }) {
  const [state, action] = useActionState(thenDone(answerForgotten, onDone), {});
  return (
    <form action={action} className="space-y-4">
      <Field help="The time you actually stopped working, in your own time zone."
        name="stopped"
        label="I stopped at"
        type="datetime-local"
        min={clock.running?.shift_started}
        max={clock.now}
        defaultValue={state.values?.stopped}
        error={state.errors?.stopped?.[0]}
        hint={`In ${zoneName(clock.timezone)}. If you are still working, enter the time now and clock in again.`}
        required
      />
      <FormMessage state={state} />
      <div className="flex justify-end">
        <SubmitButton pendingLabel="Saving…">Save</SubmitButton>
      </div>
    </form>
  );
}

function NoteButton({ note }: { note: string | null }) {
  return (
    <FormDialog
      trigger={<IconButton icon={NotebookPen} variant="outline" label={note ? "Change note" : "Add note"} />}
      title="What are you doing?"
    >
      {(close) => <NoteForm note={note} onDone={close} />}
    </FormDialog>
  );
}

function NoteForm({ note, onDone }: { note: string | null; onDone: () => void }) {
  const [state, action] = useActionState(thenDone(saveClockNote, onDone), {});
  return (
    <form action={action} className="space-y-4">
      <Field help="What you're working on. It shows on your time entries." name="note" label="Note (optional)" multiline maxLength={500} defaultValue={state.values?.note ?? note ?? ""} />
      <FormMessage state={state} />
      <div className="flex justify-end">
        <SubmitButton pendingLabel="Saving…">Save note</SubmitButton>
      </div>
    </form>
  );
}

/** The clock in the top bar: a compact button that opens the controls. */
export function ClockButton() {
  const value = use(ClockContext);
  const [open, setOpen] = useState(false);
  if (!value) return null;
  const { clock, worked, target } = value;
  const { running } = clock;
  const working = running?.kind === "work";
  const project = targetOptions(clock).find((option) => option.value === target)?.label ?? "Earlier project";
  const label = running?.forgotten
    ? "Clock still running"
    : working
      ? `Clocked in on ${project}, ${formatMinutes(worked)} today`
      : running
        ? `On a break, ${formatMinutes(worked)} today`
        : "Clock in";
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" className="max-w-56 min-w-0 gap-2 px-3" aria-label={`${label}. Open the clock`}>
          {running?.forgotten ? (
            <Status tone="warn">Still running</Status>
          ) : working ? (
            <>
              <span aria-hidden="true" className="size-[7px] shrink-0 rounded-full bg-primary" />
              <span className="tabular-nums">{formatMinutes(worked)}</span>
              <span className="truncate text-muted-foreground">{project}</span>
            </>
          ) : running ? (
            <>
              <Coffee aria-hidden="true" />
              On a break
            </>
          ) : (
            <>
              <Play aria-hidden="true" />
              Clock in
            </>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent aria-label="Clock">
        <ClockControls onDone={() => setOpen(false)} />
      </PopoverContent>
    </Popover>
  );
}

/** What the clock button opens: choose a project and clock in, or switch, take a break and clock out. */
function ClockControls({ onDone }: { onDone: () => void }) {
  const value = use(ClockContext);
  if (!value) return null;
  const { clock, worked, target, setTarget, busy, act, review, ask } = value;
  const { running } = clock;
  const working = running?.kind === "work";
  const finish = () =>
    act(async () => {
      const { error, entries } = await clockOut();
      if (error) return { error };
      onDone();
      if (entries?.length) review(entries);
      else notify("Clocked out. It was less than a minute, so nothing was saved.");
    });

  return (
    <section aria-label="Clock" className="space-y-3">
      <p className="flex flex-wrap items-baseline justify-between gap-x-3">
        {running?.forgotten ? (
          <Status tone="warn">Still running</Status>
        ) : (
          <Status tone={working ? "good" : "neutral"}>
            {working ? "Working" : running ? `On a break since ${timeOf(running.started)}` : "Clocked out"}
          </Status>
        )}
        <span className="text-muted-foreground">{formatMinutes(worked)} today</span>
      </p>
      {running?.forgotten ? (
        <Button
          variant="outline"
          className="w-full"
          onClick={() => {
            onDone();
            ask();
          }}
        >
          Say when you stopped
        </Button>
      ) : (
        <>
          <div className="flex items-end gap-2 [&>:first-child]:min-w-0 [&>:first-child]:flex-1">
            <SelectField help="The project or label your time counts toward."
              id="working-on"
              label={working ? "Switch project" : running ? "Next, work on" : "Work on"}
              placeholder="Choose a project or label"
              value={target}
              onValueChange={setTarget}
              disabled={busy}
              options={[
                ...targetOptions(clock),
                // A project that was archived, or that they have left, while the clock was running.
                ...(target && !targetOptions(clock).some((option) => option.value === target) ? [{ value: target, label: "Earlier project" }] : []),
                { value: NEW_LABEL, label: "New label…" },
              ]}
            />
            {working && <NoteButton note={running.note} />}
          </div>
          <div className="flex flex-wrap gap-2 [&>*]:grow">
            {!running && (
              <Button disabled={busy || !target} onClick={() =>
                  act(async () => {
                    const result = await clockIn(target);
                    if (!result.error) onDone();
                    return result;
                  })
                }>
                <Play aria-hidden="true" />
                Clock in
              </Button>
            )}
            {running && (
              <>
                {working ? (
                  <Button variant="outline" disabled={busy} onClick={() => act(startBreak)}>
                    <Coffee aria-hidden="true" />
                    Start break
                  </Button>
                ) : (
                  <Button variant="outline" disabled={busy || !target} onClick={() => act(() => endBreak(target))}>
                    <Play aria-hidden="true" />
                    End break
                  </Button>
                )}
                <Button variant="outline" disabled={busy} onClick={finish}>
                  <Square aria-hidden="true" />
                  Clock out
                </Button>
              </>
            )}
          </div>
        </>
      )}
      <p className="text-xs text-muted-foreground">Your time is private to you.</p>
    </section>
  );
}
