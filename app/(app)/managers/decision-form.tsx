"use client";

import type { ReactNode } from "react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { decideAccess } from "./actions";

const decisions = {
  approve: {
    label: "Approve",
    title: "Approve this manager?",
    effect: "becomes a manager. They see no projects until you give them some under Project access.",
    done: "Manager approved",
  },
  reject: {
    label: "Reject",
    title: "Reject this request?",
    effect: "gets no access. You can still approve them later.",
    done: "Request rejected",
  },
  revoke: {
    label: "Revoke",
    title: "Revoke manager access?",
    effect:
      "is locked out straight away and loses access to every project. They can't be added as an employee afterwards. If they should stay as an employee, cancel and choose Make employee instead.",
    done: "Manager access revoked",
  },
  restore: {
    label: "Restore",
    title: "Restore manager access?",
    effect: "becomes a manager again. They see no projects until you give them some under Project access.",
    done: "Manager access restored",
  },
} as const;

export type Decision = keyof typeof decisions;

type Props = { id: string; email: string; options: Decision[]; /** Shown before the others. */ children?: ReactNode };

export function Decisions({ id, email, options, children }: Props) {
  return (
    <div className="flex flex-wrap gap-2 md:justify-end">
      {children}
      {options.map((decision) => {
        const { label, title, effect, done } = decisions[decision];
        return (
          <ConfirmDialog
            key={decision}
            trigger={
              <Button variant="outline" aria-label={`${label} ${email}`}>
                {label}
              </Button>
            }
            title={title}
            description={`${email} ${effect}`}
            confirmLabel={label}
            pendingLabel="Saving…"
            destructive={decision === "reject" || decision === "revoke"}
            done={done}
            action={() => {
              const choice = new FormData();
              choice.set("id", id);
              choice.set("decision", decision);
              return decideAccess({}, choice);
            }}
          />
        );
      })}
    </div>
  );
}
