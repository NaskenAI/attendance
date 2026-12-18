"use client";

import { useActionState, useState, useTransition } from "react";
import { SubmitButton } from "@/components/button";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Field, FormMessage, SelectField } from "@/components/field";
import { FormDialog, thenDone } from "@/components/form-dialog";
import { Button } from "@/components/ui/button";
import { notify } from "@/components/ui/sonner";
import { changePage, postQuestion, setRequired, type RequiredState, type TextState } from "../actions";

/** A button that runs one change on the page and says what it did. */
export function PageButton({ id, action, label, done, answer, variant = "outline" }: {
  id: string;
  action: Parameters<typeof changePage>[1];
  label: string;
  done: string;
  answer?: string;
  variant?: "outline" | "default";
}) {
  const [pending, start] = useTransition();
  return (
    <Button variant={variant} disabled={pending} onClick={() =>
        start(async () => {
          notify((await changePage(id, action, answer)).message ?? done);
        })
      }>
      {pending ? "Saving…" : label}
    </Button>
  );
}

export function ArchivePage({ id, archived }: { id: string; archived: boolean }) {
  if (archived) return <PageButton id={id} action="restore" label="Restore page" done="Page restored" />;
  return (
    <ConfirmDialog
      trigger={<Button variant="outline">Archive page</Button>}
      title="Archive this page?"
      description="Readers no longer see it. Its versions, questions and confirmations are kept, and you can restore it."
      confirmLabel="Archive page"
      pendingLabel="Archiving…"
      done="Page archived"
      action={async () => {
        const { message } = await changePage(id, "archive");
        return message ? { error: message } : undefined;
      }}
    />
  );
}

export function RequiredForm({ id, required, project, projects }: {
  id: string;
  required: "everyone" | "project" | null;
  project: string | null;
  /** A company page can be required for one project's people. */
  projects: { value: string; label: string }[] | null;
}) {
  const [choice, setChoice] = useState<string>(required ?? "");
  return (
    <FormDialog trigger={<Button variant="outline">Required reading</Button>} title="Required reading" description="People it's required for see it at the top of Knowledge and confirm they've read it.">
      {(close) => <RequiredFields id={id} choice={choice} setChoice={setChoice} project={project} projects={projects} onDone={close} />}
    </FormDialog>
  );
}

function RequiredFields({ id, choice, setChoice, project, projects, onDone }: {
  id: string;
  choice: string;
  setChoice: (value: string) => void;
  project: string | null;
  projects: { value: string; label: string }[] | null;
  onDone: () => void;
}) {
  const [state, action] = useActionState<RequiredState, FormData>(thenDone(setRequired.bind(null, id), onDone, "Saved"), {});
  return (
    <form action={action} className="space-y-4" noValidate>
      <SelectField help="Who must read this page and press I have read this."
        id="knowledge-required"
        name="required"
        label="Required for"
        options={[
          { value: "", label: "Nobody: not required" },
          { value: "everyone", label: projects ? "Everyone" : "Everyone on this project" },
          ...(projects ? [{ value: "project", label: "One project's people" }] : []),
        ]}
        value={choice}
        onValueChange={setChoice}
      />
      {choice === "project" && projects && (
        <SelectField help="The project whose people must read it." id="knowledge-required-project" name="project_id" label="Project" placeholder="Choose a project" options={projects} defaultValue={project ?? undefined} error={state.errors?.project_id?.[0]} />
      )}
      <FormMessage state={state} />
      <div className="flex justify-end">
        <SubmitButton pendingLabel="Saving…">Save</SubmitButton>
      </div>
    </form>
  );
}

/** Asking a question, or answering one. */
export function QuestionForm({ pageId, questionId }: { pageId: string; questionId?: string }) {
  const [state, action] = useActionState<TextState, FormData>(thenDone(postQuestion.bind(null, pageId, questionId ?? null), () => {}, questionId ? "Answer posted" : "Question posted"), {});
  const id = questionId ? `answer-${questionId}` : "question";
  return (
    <form action={action} className="max-w-xl space-y-2" noValidate>
      <Field help={questionId ? "Anyone who can see the page can read your answer." : "Anyone who can see the page can read and answer it."} key={state.values ? "kept" : "clear"} name="body" id={id} label={questionId ? "Your answer" : "Ask a question"} multiline maxLength={questionId ? 4000 : 2000} defaultValue={state.values?.body} error={state.errors?.body?.[0]} />
      <FormMessage state={state} />
      <SubmitButton variant="outline" pendingLabel="Posting…">
        {questionId ? "Post answer" : "Ask"}
      </SubmitButton>
    </form>
  );
}
