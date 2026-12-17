"use client";

import { Plus } from "lucide-react";
import { useActionState, useState } from "react";
import { SubmitButton } from "@/components/button";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { FormMessage } from "@/components/field";
import { FormDialog, thenDone } from "@/components/form-dialog";
import { SharingFields, type SharingProps } from "@/components/sharing-fields";
import { EntriesForm } from "@/components/time-entries-form";
import { Button } from "@/components/ui/button";
import type { Clock, MyEntry, TimeOptions } from "@/lib/time";
import { deleteEntry, shareEntry } from "./actions";

export function AddTime({ clock }: { clock: Clock }) {
  const hourAgo = new Date(Date.parse(`${clock.now}:00Z`) - 3_600_000).toISOString().slice(0, 16);
  return (
    <FormDialog
      trigger={
        <Button>
          <Plus aria-hidden="true" />
          Add time
        </Button>
      }
      title="Add time"
      description="For time you didn't clock, up to 7 days ago. It is marked as added by hand."
    >
      {(close) => <EntriesForm options={clock} initial={{ start: hourAgo, end: clock.now }} onDone={close} />}
    </FormDialog>
  );
}

type Props = { entry: MyEntry; /** Names it for screen readers. */ name: string; options: TimeOptions; sharing: Omit<SharingProps, "initial" | "error"> };

export function EntryActions({ entry, name, options, sharing }: Props) {
  if (!entry.end) return null;
  return (
    <div className="flex flex-wrap gap-2 md:justify-end">
      {!entry.locked && (
        <FormDialog trigger={<Button variant="outline" aria-label={`Change ${name}`}>Change</Button>} title="Change time">
          {(close) => <EntriesForm entries={[entry]} options={options} split onDone={close} />}
        </FormDialog>
      )}
      {entry.kind === "work" && (
        <FormDialog
          trigger={<Button variant="outline" aria-label={`Share ${name}`}>Share</Button>}
          title="Who can see this entry"
          description={
            entry.project_id
              ? "The owner and the project's managers and tech lead always can. This decides who else."
              : "They see the times and your note, not the label's name."
          }
        >
          {(close) => <ShareForm entry={entry} sharing={sharing} onDone={close} />}
        </FormDialog>
      )}
      {!entry.locked && (
        <ConfirmDialog
          trigger={<Button variant="outline" aria-label={`Delete ${name}`}>Delete</Button>}
          title="Delete this entry?"
          description="The time is taken off your totals. You can't bring it back."
          confirmLabel="Delete entry"
          pendingLabel="Deleting…"
          destructive
          done="Entry deleted"
          action={() => deleteEntry(entry.id)}
        />
      )}
    </div>
  );
}

function ShareForm({ entry, sharing, onDone }: Pick<Props, "entry" | "sharing"> & { onDone: () => void }) {
  const [done] = useState(() => thenDone(shareEntry.bind(null, entry.id), onDone));
  const [state, action] = useActionState(done, {});
  return (
    <form action={action} className="space-y-4">
      <SharingFields {...sharing} initial={{ sharing: entry.sharing ?? "", people: entry.shared_with }} error={state.errors?.people?.[0]} />
      <FormMessage state={state} />
      <div className="flex justify-end">
        <SubmitButton pendingLabel="Saving…">Save sharing</SubmitButton>
      </div>
    </form>
  );
}
