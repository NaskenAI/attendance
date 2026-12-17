"use client";

import { FormDialog, useDialogParam } from "@/components/form-dialog";
import { startMeeting } from "./actions";
import { MeetingForm } from "./meeting-form";

type Props = { projectId: string; timeZone: string; renderedAt: number };

/** The form for a meeting outside the schedule. "?start=meeting" opens it, which is where the project's button leads. */
export function StartMeetingDialog({ projectId, timeZone, renderedAt }: Props) {
  const dialog = useDialogParam("start", "meeting");
  return (
    <FormDialog
      {...dialog}
      title="Start meeting"
      description="A meeting already at this date and time is opened instead of making a second one."
    >
      {() => (
        <MeetingForm
          save={startMeeting.bind(null, projectId)}
          submitLabel="Start meeting"
          pendingLabel="Opening…"
          timeZone={timeZone}
          renderedAt={renderedAt}
        />
      )}
    </FormDialog>
  );
}
