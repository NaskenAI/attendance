"use client";

import { ConfirmDialog } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { decideAccess } from "./actions";

const decisions = {
  approve: {
    label: "Approve",
    title: "Approve this admin?",
    effect: "can see and change every project, its people and its attendance.",
    done: "Admin approved",
  },
  reject: {
    label: "Reject",
    title: "Reject this request?",
    effect: "gets no access. You can still approve them later.",
    done: "Request rejected",
  },
  revoke: {
    label: "Revoke",
    title: "Revoke admin access?",
    effect: "loses access straight away. You can restore it later.",
    done: "Admin access revoked",
  },
  restore: {
    label: "Restore",
    title: "Restore admin access?",
    effect: "can again see and change every project.",
    done: "Admin access restored",
  },
} as const;

export type Decision = keyof typeof decisions;

export function Decisions({ id, email, options }: { id: string; email: string; options: Decision[] }) {
  return (
    <div className="flex flex-wrap gap-2 md:justify-end">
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
