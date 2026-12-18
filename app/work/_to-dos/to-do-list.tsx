"use client";

import { cn } from "cn";
import { Pencil, Trash2 } from "lucide-react";
import { useActionState, useOptimistic, useTransition } from "react";
import { SubmitButton } from "@/components/button";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Field, FormMessage, SelectField } from "@/components/field";
import { FormDialog, thenDone } from "@/components/form-dialog";
import { IconButton } from "@/components/icon-button";
import { SharingFields, type SharingProps } from "@/components/sharing-fields";
import { Checkbox } from "@/components/ui/checkbox";
import { notifyProblem } from "@/components/ui/sonner";
import { formatDay } from "@/lib/dates";
import { sharingLevels } from "@/lib/sharing";
import type { ToDo } from "@/lib/to-dos";
import { addToDo, deleteToDo, saveToDo, setDone } from "./actions";

export function QuickAdd() {
  const [state, action] = useActionState(addToDo, {});
  return (
    <form action={action} className="flex flex-wrap items-start gap-3">
      <div className="w-full min-w-0 sm:w-auto sm:flex-1">
        <Field help="What you need to do, in a few words." id="new-title" name="title" label="New to-do" placeholder="Send the weekly update" maxLength={200} required defaultValue={state.values?.title} error={state.errors?.title?.[0]} />
      </div>
      <div className="min-w-36 flex-1 sm:flex-none">
        <Field help="Optional. The day it should be done by." id="new-due" name="due_on" label="Due (optional)" type="date" defaultValue={state.values?.due_on} error={state.errors?.due_on?.[0]} />
      </div>
      {/* Level with the fields, below their labels. */}
      <div className="pt-6">
        <SubmitButton pendingLabel="Adding…">Add to-do</SubmitButton>
      </div>
      {state.message && <FormMessage state={state} />}
    </form>
  );
}

type Props = {
  toDo: ToDo;
  overdue: boolean;
  projects: { id: string; name: string }[];
  sharing: Omit<SharingProps, "initial" | "error">;
};

export function ToDoRow({ toDo, overdue, projects, sharing }: Props) {
  const [done, show] = useOptimistic(toDo.done);
  const [, startTransition] = useTransition();
  const shared = toDo.sharing ?? sharing.follows ?? "private";
  const details = [
    toDo.due_on && `Due ${formatDay(toDo.due_on)}`,
    toDo.project,
    shared !== "private" && `Seen by: ${sharingLevels[shared].toLowerCase()}`,
  ].filter(Boolean);
  return (
    <li className="flex items-start gap-1 px-4 py-2">
      <label className="flex min-h-9 min-w-0 flex-1 cursor-pointer items-start gap-3 py-2 pointer-coarse:min-h-11">
        <Checkbox
          aria-describedby="to-do-done-help"
          checked={done}
          className="mt-0.5"
          onClick={() =>
            startTransition(async () => {
              show(!done);
              const { message } = await setDone(toDo.id, !done);
              if (message) notifyProblem(message);
            })
          }
        />
        <span className="min-w-0 break-words">
          <span className={cn(done && "text-muted-foreground line-through")}>{toDo.title}</span>
          {toDo.notes && <span className="line-clamp-3 whitespace-pre-line text-xs text-muted-foreground">{toDo.notes}</span>}
          {details.length > 0 && <span className={cn("block text-xs", overdue ? "text-destructive" : "text-muted-foreground")}>{details.join(", ")}</span>}
        </span>
      </label>
      <FormDialog trigger={<IconButton icon={Pencil} label={`Edit ${toDo.title}`} />} title="Edit to-do">
        {(close) => <ToDoForm toDo={toDo} projects={projects} sharing={sharing} onDone={close} />}
      </FormDialog>
      <ConfirmDialog
        trigger={<IconButton icon={Trash2} label={`Delete ${toDo.title}`} />}
        title="Delete this to-do?"
        description="You can't bring it back."
        confirmLabel="Delete to-do"
        pendingLabel="Deleting…"
        destructive
        done="To-do deleted"
        action={() => deleteToDo(toDo.id)}
      />
    </li>
  );
}

function ToDoForm({ toDo, projects, sharing, onDone }: Omit<Props, "overdue"> & { onDone: () => void }) {
  const [state, action] = useActionState(thenDone(saveToDo.bind(null, toDo.id), onDone), {});
  const { values, errors } = state;
  return (
    <form action={action} className="space-y-4">
      <Field help="What you need to do, in a few words." name="title" label="To-do" maxLength={200} required defaultValue={values?.title ?? toDo.title} error={errors?.title?.[0]} />
      <Field help="Anything that helps you do it later." name="notes" label="Notes (optional)" multiline maxLength={2000} defaultValue={values?.notes ?? toDo.notes ?? ""} error={errors?.notes?.[0]} />
      <Field help="Optional. The day it should be done by." name="due_on" label="Due (optional)" type="date" defaultValue={values?.due_on ?? toDo.due_on ?? ""} error={errors?.due_on?.[0]} />
      <SelectField help="Optional. Ties the to-do to a project."
        id="to-do-project"
        name="project_id"
        label="Project (optional)"
        defaultValue={values?.project_id ?? toDo.project_id ?? ""}
        options={[
          { value: "", label: "No project" },
          ...projects.map(({ id, name }) => ({ value: id, label: name })),
          ...(toDo.project_id && !projects.some(({ id }) => id === toDo.project_id) ? [{ value: toDo.project_id, label: toDo.project ?? "Earlier project" }] : []),
        ]}
        error={errors?.project_id?.[0]}
      />
      <SharingFields {...sharing} initial={{ sharing: toDo.sharing ?? "", people: toDo.shared_with }} error={errors?.people?.[0]} />
      <FormMessage state={state} />
      <div className="flex justify-end">
        <SubmitButton pendingLabel="Saving…">Save to-do</SubmitButton>
      </div>
    </form>
  );
}
