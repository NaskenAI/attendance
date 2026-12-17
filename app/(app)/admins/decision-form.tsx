"use client";

import { ConfirmDialog } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { decideAccess } from "./actions";

const decisions = {
  approve: {
    label: "Approve",
    title: "Approve this admin?",
    effect: "becomes an admin. They see no projects until you give them some under Project access.",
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
    effect: "loses access straight away, and their access to each project is removed. You can restore them later.",
    done: "Admin access revoked",
  },
  restore: {
    label: "Restore",
    title: "Restore admin access?",
    effect: "becomes an admin again. They see no projects until you give them some under Project access.",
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
