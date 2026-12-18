"use client";

import { useActionState, useState, useTransition } from "react";
import { SubmitButton } from "@/components/button";
import { Field, FormMessage, SelectField } from "@/components/field";
import { FormDialog, thenDone } from "@/components/form-dialog";
import { Button } from "@/components/ui/button";
import { changeWorkItem, createWorkItem, raiseBlocker, settleBlocker, takeBlocker, type BlockerState, type ItemState, type NoteState } from "./actions";

export type Askable = { id: string; name: string; default_due_on: string; people: { id: string; name: string }[] }[];

/** The project field, which picks the people who can be asked. Hidden when there is only one. */
function useProject(projects: Askable, chosen?: string) {
  const [project, setProject] = useState(chosen ?? (projects.length === 1 ? projects[0].id : ""));
  const field =
    projects.length === 1 ? (
      <input type="hidden" name="project_id" value={projects[0].id} />
    ) : (
      <SelectField help="The project the request belongs to. Its managers see it if it's overdue."
        id="work-project"
        name="project_id"
        label="Project"
        placeholder="Choose a project"
        options={projects.map(({ id, name }) => ({ value: id, label: name }))}
        value={project}
        onValueChange={setProject}
      />
    );
  return { field, project: projects.find(({ id }) => id === project) };
}

export function NewWorkItem({ projects, primary = true }: { projects: Askable; primary?: boolean }) {
  return (
    <FormDialog
      trigger={<Button variant={primary ? "default" : "outline"}>New work item</Button>}
      title="Ask someone for something"
      description="They see it in Catch-up and in their own list. If it isn't done or declined by the due date, the project's managers and the owner see it as overdue."
    >
      {(close) => <ItemForm projects={projects} onDone={close} />}
    </FormDialog>
  );
}

function ItemForm({ projects, onDone }: { projects: Askable; onDone: () => void }) {
  const [state, action] = useActionState<ItemState, FormData>(thenDone(createWorkItem, onDone), {});
  const { field, project } = useProject(projects, state.values?.project_id);
  const { values, errors } = state;
  return (
    <form action={action} className="space-y-4" noValidate>
      {field}
      <Field help="A short title saying what you need, such as Review the login page." name="title" id="work-title" label="What are you asking for?" placeholder="Review the login page" maxLength={200} defaultValue={values?.title} error={errors?.title?.[0]} />
      <Field help="Anything that helps them do it: links, context, what done looks like." name="details" id="work-details" label="Details (optional)" multiline maxLength={4000} defaultValue={values?.details} error={errors?.details?.[0]} />
      <SelectField help="The person who should do it. They see it in My work."
        key={project?.id}
        id="work-assignee"
        name="assignee_id"
        label="Assigned to"
        placeholder={project ? "Choose someone" : "Choose a project first"}
        disabled={!project}
        options={(project?.people ?? []).map(({ id, name }) => ({ value: id, label: name }))}
        defaultValue={values?.assignee_id}
        error={errors?.assignee_id?.[0]}
      />
      <Field help="Defaults to 2 working days. Overdue items go to managers."
        key={`due-${project?.id}`}
        name="due_on"
        id="work-due"
        label="Due date"
        type="date"
        defaultValue={values?.due_on ?? project?.default_due_on}
        hint="Starts at the project's usual number of working days, Monday to Friday."
        error={errors?.due_on?.[0]}
      />
      <FormMessage state={state} />
      <div className="flex justify-end">
        <SubmitButton pendingLabel="Sending…">Send</SubmitButton>
      </div>
    </form>
  );
}

export function RaiseBlocker({ projects, itemId, primary = false }: { projects: Askable; itemId?: string; primary?: boolean }) {
  return (
    <FormDialog
      trigger={<Button variant={primary ? "default" : "outline"}>Raise a blocker</Button>}
      title="Raise a blocker"
      description="Everyone in the project can see it, and anyone can say they're on it."
    >
      {(close) => <BlockerForm projects={projects} itemId={itemId} onDone={close} />}
    </FormDialog>
  );
}

function BlockerForm({ projects, itemId, onDone }: { projects: Askable; itemId?: string; onDone: () => void }) {
  const [state, action] = useActionState<BlockerState, FormData>(thenDone(raiseBlocker, onDone), {});
  const { field, project } = useProject(projects, state.values?.project_id);
  const { values, errors } = state;
  return (
    <form action={action} className="space-y-4" noValidate>
      {field}
      <input type="hidden" name="item_id" value={itemId ?? ""} />
      <Field help="What can't move forward, such as Release 2.1." name="what" id="blocker-what" label="What is blocked?" placeholder="Release 2.1" maxLength={200} defaultValue={values?.what} error={errors?.what?.[0]} />
      <Field help="What is in the way, so someone can help." name="why" id="blocker-why" label="Why?" multiline maxLength={2000} defaultValue={values?.why} error={errors?.why?.[0]} />
      <SelectField help="Optional. The person who can most likely clear it."
        key={project?.id}
        id="blocker-unblocker"
        name="unblocker_id"
        label="Who can unblock it? (optional)"
        placeholder="Not sure"
        disabled={!project}
        options={[{ value: "", label: "Not sure" }, ...(project?.people ?? []).map(({ id, name }) => ({ value: id, label: name }))]}
        defaultValue={values?.unblocker_id}
      />
      <FormMessage state={state} />
      <div className="flex justify-end">
        <SubmitButton pendingLabel="Raising…">Raise blocker</SubmitButton>
      </div>
    </form>
  );
}

type Change = Parameters<typeof changeWorkItem>[0];

/** A dialog with a note, for each change to an item. */
export function ChangeItem({ id, change, label, title, note, done, primary }: {
  id: string;
  change: Change;
  label: string;
  title: string;
  note: { label: string; hint?: string; help?: string };
  done: string;
  primary?: boolean;
}) {
  return (
    <FormDialog trigger={<Button variant={primary ? "default" : "outline"}>{label}</Button>} title={title}>
      {(close) => <NoteForm action={changeWorkItem.bind(null, change, id)} note={note} button={label} done={done} onDone={close} />}
    </FormDialog>
  );
}

export function SettleBlocker({ id, kind }: { id: string; kind: "resolve" | "reopen" }) {
  const label = kind === "resolve" ? "Resolve" : "Reopen";
  return (
    <FormDialog trigger={<Button variant="outline">{label}</Button>} title={kind === "resolve" ? "Resolve this blocker?" : "Reopen this blocker?"}>
      {(close) => (
        <NoteForm
          action={settleBlocker.bind(null, kind, id)}
          note={{ label: kind === "resolve" ? "How was it resolved?" : "Why is it blocked again?" }}
          button={label}
          done={kind === "resolve" ? "Blocker resolved" : "Blocker reopened"}
          onDone={close}
        />
      )}
    </FormDialog>
  );
}

function NoteForm({ action: run, note, button, done, onDone }: {
  action: (previous: NoteState, formData: FormData) => Promise<NoteState>;
  note: { label: string; hint?: string; help?: string };
  button: string;
  done: string;
  onDone: () => void;
}) {
  const [state, action] = useActionState<NoteState, FormData>(thenDone(run, onDone, done), {});
  return (
    <form action={action} className="space-y-4" noValidate>
      <Field name="note" id="work-note" label={note.label} help={note.help ?? "It goes in the item's history with your name, so everyone involved can see it."} hint={note.hint} multiline maxLength={2000} defaultValue={state.values?.note} error={state.errors?.note?.[0]} />
      <FormMessage state={state} />
      <div className="flex justify-end">
        <SubmitButton pendingLabel="Saving…">{button}</SubmitButton>
      </div>
    </form>
  );
}

export function TakeBlocker({ id }: { id: string }) {
  const [pending, start] = useTransition();
  const [problem, setProblem] = useState<string>();
  return (
    <div className="space-y-1">
      <Button disabled={pending} onClick={() => start(async () => setProblem((await takeBlocker(id)).message))}>
        {pending ? "Saving…" : "I'm on it"}
      </Button>
      <p aria-live="polite" className="text-destructive empty:hidden">
        {problem}
      </p>
    </div>
  );
}
