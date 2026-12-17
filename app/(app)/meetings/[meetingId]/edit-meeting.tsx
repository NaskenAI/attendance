"use client";

import { ConfirmDialog } from "@/components/confirm-dialog";
import { FormDialog, thenDone } from "@/components/form-dialog";
import { Button } from "@/components/ui/button";
import { deleteMeeting, editMeeting } from "../actions";
import { MeetingForm } from "../meeting-form";

type EditProps = { id: string; timeZone: string; initial: { date: string; time: string; name: string } };

export function EditMeeting({ id, timeZone, initial }: EditProps) {
  return (
    <FormDialog
      trigger={<Button variant="outline">Edit meeting</Button>}
      title="Edit meeting"
      description="Changing the date can change who is expected."
    >
      {(close) => (
        <MeetingForm
          save={thenDone(editMeeting.bind(null, id), close)}
          submitLabel="Save meeting"
          pendingLabel="Saving…"
          timeZone={timeZone}
          renderedAt={0}
          initial={initial}
        />
      )}
    </FormDialog>
  );
}

export function DeleteMeeting({ id, name, cancelled }: { id: string; name: string; cancelled?: boolean }) {
  const label = cancelled ? "Remove cancellation" : "Delete meeting";
  return (
    <ConfirmDialog
      trigger={<Button variant="outline">{label}</Button>}
      title={cancelled ? "Remove cancellation?" : "Delete meeting?"}
      description={
        cancelled
          ? `“${name}” goes back to being a date that was not recorded.`
          : `“${name}” is deleted with its attendance and notes. This can't be undone.`
      }
      confirmLabel={label}
      pendingLabel="Deleting…"
      destructive
      action={() => deleteMeeting(id)}
    />
  );
}
