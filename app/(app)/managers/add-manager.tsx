"use client";

import Link from "next/link";
import { useActionState } from "react";
import { SubmitButton } from "@/components/button";
import { CopyInstructions } from "@/components/copy-instructions";
import { Field, FormMessage } from "@/components/field";
import { FormDialog } from "@/components/form-dialog";
import { Button } from "@/components/ui/button";
import { inviteManager, type InviteState } from "./actions";
import { InviteAccess } from "./invite-access";

type Projects = { id: string; name: string }[];

/** For the Owner: adds a manager by the Google email they will sign in with. */
export function AddManager({ projects, emailReady }: { projects: Projects; emailReady: boolean }) {
  return (
    <FormDialog
      trigger={<Button>Add manager</Button>}
      title="Add manager"
      description="They become a manager with this access as soon as they sign in with Google using this email. No request to approve."
    >
      {(close) => <AddManagerForm projects={projects} emailReady={emailReady} onClose={close} />}
    </FormDialog>
  );
}

function AddManagerForm({ projects, emailReady, onClose }: { projects: Projects; emailReady: boolean; onClose: () => void }) {
  const [state, action] = useActionState<InviteState, FormData>(inviteManager, {});
  const { values, errors, done } = state;

  if (done) {
    return (
      <div className="space-y-4">
        <p aria-live="polite">
          {done.approved
            ? `${done.name} had already signed in, so they are a manager now, with the access you chose.`
            : done.emailed
              ? `Invite saved. We emailed ${done.email} how to sign in. The invite lasts 30 days.`
              : `Invite saved. It lasts 30 days. Send them these instructions:`}
        </p>
        {!done.approved && !done.emailed && <p className="text-sm text-muted-foreground select-all">{done.instructions}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          {!done.approved && <CopyInstructions text={done.instructions} label="Copy sign-in instructions" />}
          <Button onClick={onClose}>Done</Button>
        </div>
      </div>
    );
  }

  return (
    <form action={action} className="space-y-4" noValidate>
      <Field
        name="full_name"
        label="Full name"
        placeholder="Priya Sharma"
        required
        maxLength={120}
        autoComplete="off"
        defaultValue={values?.full_name}
        error={errors?.full_name?.[0]}
      />
      <Field
        name="email"
        label="Google email"
        help="The Google account they will sign in with. It must match exactly, apart from capital letters."
        type="email"
        placeholder="priya@example.com"
        required
        maxLength={254}
        autoComplete="off"
        defaultValue={values?.email}
        error={errors?.email?.[0]}
      />
      <InviteAccess projects={projects} idPrefix="add-manager" />
      {state.employee && (
        <p className="text-destructive" role="alert">
          This email belongs to an employee, {state.employee.name}. An email can&apos;t be both. To make them a manager, use{" "}
          <Link href={state.employee.href} className="underline">
            Make manager on their page
          </Link>
          .
        </p>
      )}
      {state.confirm && (
        <div className="space-y-2" role="alert">
          <p>{state.confirm}</p>
          {/* Sends the same form again, saying yes. */}
          <SubmitButton name="confirm" value="1" variant="outline" pendingLabel="Saving…">
            Yes, add them anyway
          </SubmitButton>
        </div>
      )}
      <FormMessage state={state} />
      <p className="text-xs text-muted-foreground">
        {emailReady ? "We email them how to sign in." : "Email isn't set up, so you'll get sign-in instructions to send them yourself."}
      </p>
      <div className="flex justify-end">
        <SubmitButton pendingLabel="Saving…">
          Add manager
        </SubmitButton>
      </div>
    </form>
  );
}
