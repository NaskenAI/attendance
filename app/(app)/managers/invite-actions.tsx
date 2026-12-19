"use client";

import { useState, useTransition } from "react";
import { CopyInstructions } from "@/components/copy-instructions";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { FormDialog } from "@/components/form-dialog";
import { Button } from "@/components/ui/button";
import { notify, notifyProblem } from "@/components/ui/sonner";
import { changeInvite, renewInvite, revokeInvite } from "./actions";
import { InviteAccess } from "./invite-access";

type Props = {
  id: string;
  email: string;
  expired: boolean;
  instructions: string;
  projects: { id: string; name: string }[];
  access: Record<string, "view" | "manage">;
};

/** Change access, Revoke, Renew (once expired) and Copy sign-in instructions, for one pending invite. */
export function InviteActions({ id, email, expired, instructions, projects, access }: Props) {
  const [renewing, startRenew] = useTransition();
  return (
    <div className="flex flex-wrap gap-2">
      <FormDialog
        trigger={
          <Button variant="outline" aria-label={`Change access: ${email}`}>
            Change access
          </Button>
        }
        title={`Change access for ${email}`}
        description="They get this when they sign in. Nothing changes for them until then."
      >
        {(close) => <ChangeAccess id={id} projects={projects} access={access} onDone={close} />}
      </FormDialog>
      <ConfirmDialog
        trigger={
          <Button variant="outline" aria-label={`Revoke invite: ${email}`}>
            Revoke
          </Button>
        }
        title="Revoke this invite?"
        description={`If ${email} signs in later, they land as a request for you to decide.`}
        confirmLabel="Revoke invite"
        pendingLabel="Revoking…"
        destructive
        done="Invite revoked"
        action={() => revokeInvite(id)}
      />
      {expired && (
        <Button
          variant="outline"
          disabled={renewing}
          aria-label={`Renew invite: ${email}`}
          onClick={() =>
            startRenew(async () => {
              const { error, emailed } = await renewInvite(id, email);
              if (error) notifyProblem(error);
              else notify(emailed ? "Invite renewed for 30 days and emailed again" : "Invite renewed for 30 days");
            })
          }
        >
          {renewing ? "Renewing…" : "Renew"}
        </Button>
      )}
      <CopyInstructions text={instructions} label="Copy sign-in instructions" ariaLabel={`Copy sign-in instructions: ${email}`} />
    </div>
  );
}

function ChangeAccess({ id, projects, access, onDone }: Pick<Props, "id" | "projects" | "access"> & { onDone: () => void }) {
  const [problem, setProblem] = useState<string>();
  const [pending, start] = useTransition();
  return (
    <form
      className="space-y-4"
      action={(formData) =>
        start(async () => {
          const { error } = await changeInvite(id, formData);
          if (error) setProblem(error);
          else {
            notify("Access saved");
            onDone();
          }
        })
      }
    >
      <InviteAccess projects={projects} initial={access} idPrefix={`change-${id}`} />
      <p aria-live="polite" className="text-destructive empty:hidden">
        {problem}
      </p>
      <div className="flex justify-end">
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : "Save access"}
        </Button>
      </div>
    </form>
  );
}
