"use client";

import { useActionState, useTransition } from "react";
import { SubmitButton } from "@/components/button";
import { Field, FormMessage } from "@/components/field";
import { FormDialog, thenDone } from "@/components/form-dialog";
import { Button } from "@/components/ui/button";
import { notify } from "@/components/ui/sonner";
import { changeSection, saveSection, type SectionState } from "../actions";

export function SectionForm({ id, title, onDone }: { id?: string; title?: string; onDone?: () => void }) {
  const [state, action] = useActionState<SectionState, FormData>(thenDone(saveSection.bind(null, id ?? null), onDone ?? (() => {}), id ? "Section renamed" : "Section added"), {});
  return (
    <form action={action} className="flex flex-wrap items-end gap-2" noValidate>
      <div className="w-full sm:w-72">
        <Field help="A short name such as Rules, Best practices or How-tos." key={state.values ? "kept" : "clear"} name="title" id={id ? `section-${id}` : "new-section"} label={id ? "Name" : "New section"} maxLength={80} defaultValue={state.values?.title ?? title} error={state.errors?.title?.[0]} />
      </div>
      <SubmitButton variant="outline" pendingLabel="Saving…">
        {id ? "Rename" : "Add section"}
      </SubmitButton>
      <FormMessage state={state} />
    </form>
  );
}

export function SectionRow({ section, first, last }: { section: { id: string; title: string; archived: boolean; pages: unknown[] }; first: boolean; last: boolean }) {
  const [pending, start] = useTransition();
  const run = (action: Parameters<typeof changeSection>[1], done: string) =>
    start(async () => {
      notify((await changeSection(section.id, action)).message ?? done);
    });
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 p-3">
      <span>
        {section.title}
        <span className="text-muted-foreground">
          {" "}
          ({section.pages.length} company page{section.pages.length === 1 ? "" : "s"}){section.archived ? ", archived" : ""}
        </span>
      </span>
      <span className="flex flex-wrap gap-2">
        <Button variant="outline" disabled={pending || first} onClick={() => run("up", "Moved up")}>
          Move up
        </Button>
        <Button variant="outline" disabled={pending || last} onClick={() => run("down", "Moved down")}>
          Move down
        </Button>
        <FormDialog trigger={<Button variant="outline">Rename</Button>} title="Rename section">
          {(close) => <SectionForm id={section.id} title={section.title} onDone={close} />}
        </FormDialog>
        <Button variant="outline" disabled={pending} onClick={() => run(section.archived ? "restore" : "archive", section.archived ? "Section restored" : "Section archived")}>
          {section.archived ? "Restore" : "Archive"}
        </Button>
      </span>
    </li>
  );
}
