import type { Metadata } from "next";
import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { formatDay, meetingName, zoneName } from "@/lib/dates";
import { byName } from "@/lib/employee-sort";
import { getProject } from "@/lib/projects";
import type { Checklist } from "@/lib/report";
import { getChecklist } from "@/lib/report-data";
import { editMeeting } from "../actions";
import { MeetingForm } from "../meeting-form";
import { AttendanceChecklist } from "./checklist";
import { DeleteMeeting } from "./delete-meeting";
import { NotesBox } from "./notes-box";
import { StatusButton } from "./status-button";

export const metadata: Metadata = { title: "Meeting" };

export default async function MeetingPage({ params }: PageProps<"/meetings/[meetingId]">) {
  await requireAdmin();
  const meeting = await getChecklist((await params).meetingId);
  const project = await getProject(meeting.project_id);
  const when = meetingName(meeting.meeting_date, meeting.start_time);

  return (
    <div className="max-w-xl space-y-5">
      <div>
        <Link
          href={`/projects/${meeting.project_id}/meetings`}
          className="inline-flex min-h-11 items-center break-words text-accent underline"
        >
          All meetings for {meeting.project_name}
        </Link>
        <h1 className="text-2xl font-bold break-words">{meeting.name}</h1>
        <p className="text-muted">
          {meeting.name !== when && `${when} `}
          {zoneName(project.timezone)}
        </p>
      </div>
      {meeting.status === "cancelled" ? (
        <section className="space-y-4">
          <p className="break-words">
            <strong>Cancelled:</strong> {meeting.cancel_reason}
          </p>
          <p className="text-muted">Nobody is counted as missing it.</p>
          <div className="flex flex-wrap gap-3">
            <StatusButton id={meeting.id} change="held" label="It was held: take attendance" />
            <DeleteMeeting id={meeting.id} name={meeting.name} cancelled />
          </div>
        </section>
      ) : (
        <HeldMeeting meeting={meeting} timeZone={project.timezone} />
      )}
    </div>
  );
}

function HeldMeeting({ meeting, timeZone }: { meeting: Checklist; timeZone: string }) {
  return (
    <>
      {meeting.employees.length === 0 ? (
        <p className="text-muted">
          Nobody was in this project on {formatDay(meeting.meeting_date)}. Employees count from the day they are added.{" "}
          <Link href={`/projects/${meeting.project_id}/people`} className="text-accent underline">
            See employees
          </Link>
        </p>
      ) : (
        // A new date can change who is expected, so the list starts afresh.
        <AttendanceChecklist
          key={`${meeting.id} ${meeting.meeting_date}`}
          meetingId={meeting.id}
          employees={meeting.employees.toSorted(byName)}
        />
      )}
      <div className="flex flex-wrap items-center gap-3">
        {meeting.finished && <p className="font-medium text-good">✓ Done. You can still change anything.</p>}
        <StatusButton
          id={meeting.id}
          change={meeting.finished ? "reopen" : "done"}
          label={meeting.finished ? "Reopen meeting" : "Mark meeting as done"}
        />
      </div>
      <NotesBox
        key={meeting.id}
        meetingId={meeting.id}
        initial={{ notes: meeting.notes, version: meeting.notes_version }}
      />
      <details className="rounded-lg border border-line bg-surface">
        <summary className="flex min-h-12 cursor-pointer items-center px-4 font-medium text-accent underline">
          Edit or delete this meeting
        </summary>
        <div className="space-y-5 border-t border-line p-4">
          <MeetingForm
            key={`${meeting.meeting_date} ${meeting.start_time} ${meeting.name}`}
            save={editMeeting.bind(null, meeting.id)}
            submitLabel="Save meeting"
            pendingLabel="Saving…"
            timeZone={timeZone}
            renderedAt={0}
            initial={{ date: meeting.meeting_date, time: meeting.start_time, name: meeting.name }}
          />
          <DeleteMeeting id={meeting.id} name={meeting.name} />
        </div>
      </details>
    </>
  );
}
