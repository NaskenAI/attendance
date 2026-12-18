"use client";

import { useActionState, useState } from "react";
import { SubmitButton } from "@/components/button";
import { Field, FormMessage, SelectField } from "@/components/field";
import { thenDone } from "@/components/form-dialog";
import { HelpTip } from "@/components/help-tip";
import { SharingFields, type SharingProps } from "@/components/sharing-fields";
import { Checkbox } from "@/components/ui/checkbox";
import type { Item } from "@/lib/timeline";
import { saveEvent } from "./actions";

export type EventFormProps = { projects: { id: string; name: string }[]; sharing: Omit<SharingProps, "initial" | "error"> };
type Times = { starts_on: string; start_time: string; ends_on: string; end_time: string };

/** The dates and times of an event, as its form shows them. */
export function timesOf({ start, end, event }: Item): Times {
  return start
    ? { starts_on: start.slice(0, 10), start_time: start.slice(11), ends_on: end!.slice(0, 10), end_time: end!.slice(11) }
    : { starts_on: event!.starts_on!, start_time: "09:00", ends_on: event!.ends_on!, end_time: "10:00" };
}

export function EventForm({ item, times, projects, sharing, onDone }: EventFormProps & { item?: Item; times: Times; onDone: () => void }) {
  const [state, action] = useActionState(thenDone(saveEvent.bind(null, item?.event?.id ?? null), onDone), {});
  const { values, errors } = state;
  const [allDay, setAllDay] = useState(Boolean(item && !item.start));
  const [start, setStart] = useState(times.starts_on);
  const [end, setEnd] = useState(times.ends_on);
  return (
    <form action={action} className="space-y-4">
      <Field help="A short name for the event, such as Sprint review." name="title" label="Title" maxLength={200} required defaultValue={values?.title ?? item?.title ?? ""} error={errors?.title?.[0]} />
      {allDay && <input type="hidden" name="all_day" value="on" />}
      <span className="flex flex-wrap items-center gap-x-1">
        <label className="flex min-h-9 w-fit cursor-pointer items-center gap-2 pointer-coarse:min-h-11">
          <Checkbox aria-describedby="all-day-help" checked={allDay} onClick={() => setAllDay(!allDay)} />
          All day
        </label>
        <HelpTip id="all-day-help" label="All day" text="For things without a time, such as a holiday. It fills the whole day." />
      </span>
      <div className="grid grid-cols-2 gap-3">
        <Field help="The day it starts."
          name="starts_on"
          label="Starts"
          type="date"
          required
          value={start}
          onChange={({ target }) => {
            setStart(target.value);
            // An event that moves to a later day ends there too.
            if (end < target.value) setEnd(target.value);
          }}
          error={errors?.starts_on?.[0]}
        />
        {!allDay && <Field help="When it starts, in your own time zone. Leave it empty for an all-day event." name="start_time" label="Start time" type="time" required defaultValue={values?.start_time ?? times.start_time} error={errors?.start_time?.[0]} />}
        <Field help="The day it ends." name="ends_on" label="Ends" type="date" required value={end} onChange={({ target }) => setEnd(target.value)} error={errors?.ends_on?.[0]} />
        {!allDay && <Field help="When it ends, in your own time zone." name="end_time" label="End time" type="time" required defaultValue={values?.end_time ?? times.end_time} error={errors?.end_time?.[0]} />}
      </div>
      <SelectField help="Ties the event to a project, so its people can see it if you share it."
        id="event-project"
        name="project_id"
        label="Project (optional)"
        defaultValue={values?.project_id ?? item?.project_id ?? ""}
        options={[
          { value: "", label: "No project" },
          ...projects.map(({ id, name }) => ({ value: id, label: name })),
          ...(item?.project_id && !projects.some(({ id }) => id === item.project_id) ? [{ value: item.project_id, label: item.project ?? "Earlier project" }] : []),
        ]}
        error={errors?.project_id?.[0]}
      />
      <Field help="Where it happens: a room, an address or a meeting link." name="location" label="Location or link (optional)" maxLength={500} defaultValue={values?.location ?? item?.location ?? ""} error={errors?.location?.[0]} />
      <Field help="Anything people should know or bring." name="notes" label="Notes (optional)" multiline maxLength={2000} defaultValue={values?.notes ?? item?.note ?? ""} error={errors?.notes?.[0]} />
      <SharingFields
        {...sharing}
        initial={{ sharing: item?.event?.sharing ?? "", people: item?.event?.shared_with ?? [], asBusy: item?.event?.as_busy }}
        error={errors?.people?.[0]}
      />
      <FormMessage state={state} />
      <div className="flex justify-end">
        <SubmitButton pendingLabel="Saving…">{item ? "Save event" : "Add event"}</SubmitButton>
      </div>
    </form>
  );
}
