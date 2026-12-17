"use client";

import { unlockEntry } from "@/app/time/actions";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";

export function UnlockEntry({ id, name, person }: { id: string; name: string; person: string }) {
  return (
    <div className="flex md:justify-end">
      <ConfirmDialog
        trigger={
          <Button variant="outline" aria-label={`Unlock ${name}`}>
            Unlock
          </Button>
        }
        title="Unlock this entry?"
        description={`${person} can change or delete it for the next 7 days. The audit log records that you unlocked it, and what they change.`}
        confirmLabel="Unlock entry"
        pendingLabel="Unlocking…"
        done="Entry unlocked"
        action={() => unlockEntry(id)}
      />
    </div>
  );
}
