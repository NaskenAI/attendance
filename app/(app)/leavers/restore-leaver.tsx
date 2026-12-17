"use client";

import { ConfirmDialog } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { restoreLeaver } from "./actions";

/** Brings someone back with all their history. */
export function RestoreLeaver({ kind, id, name }: { kind: "employee" | "manager"; id: string; name: string }) {
  return (
    <ConfirmDialog
      trigger={
        <Button variant="outline" aria-label={`Restore ${name}`}>
          Restore
        </Button>
      }
      title={`Restore ${name}?`}
      description={
        kind === "manager"
          ? "They can sign in again as a manager, with no projects until you give them access."
          : "They can sign in again with the same account and all their history. Any tech lead level they had is not given back."
      }
      confirmLabel="Restore"
      pendingLabel="Restoring…"
      done={`${name} restored`}
      action={() => restoreLeaver(kind, id)}
    />
  );
}
