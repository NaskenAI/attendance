import { Users } from "lucide-react";
import type { Metadata } from "next";
import { ButtonLink } from "@/components/button-link";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { Status } from "@/components/status";
import { canManage, getOwnRecord, homeCrumb } from "@/lib/access";
import { requireProjectViewer } from "@/lib/auth";
import { formatDay, meetingName, zoneName } from "@/lib/dates";
import { byName } from "@/lib/employee-sort";
import { getProject } from "@/lib/projects";
import { getChecklist } from "@/lib/report-data";
import { AttendanceChecklist } from "./checklist";
import { DeleteMeeting, EditMeeting } from "./edit-meeting";
import { NotesBox } from "./notes-box";
import { StatusButton } from "./status-button";

export const metadata: Metadata = { title: "Meeting" };

export default async function MeetingPage({ params }: PageProps<"/meetings/[meetingId]">) {
  await requireProjectViewer();
  const meeting = await getChecklist((await params).meetingId);
  const project = await getProject(meeting.project_id);
  const manages = await canManage(project.id);
  const own = await getOwnRecord();
  // Deleting it would clear a tech lead's own attendance.
  const expectedHere = own !== null && meeting.employees.some(({ id }) => id === own);
  const when = meetingName(meeting.meeting_date, meeting.start_time);
  const zone = zoneName(project.timezone);
  const cancelled = meeting.status === "cancelled";

  return (
    <div className="max-w-2xl space-y-6">
      <PageHeader
        title={meeting.name}
        crumbs={[
          await homeCrumb(),
          { href: `/projects/${project.id}`, label: project.name },
          { href: `/projects/${project.id}/meetings`, label: "Meetings" },
        ]}
        description={meeting.name === when ? `Times are in ${zone}.` : `${when} ${zone}.`}
        actions={
          manages &&
          !cancelled && (
            <>
              <EditMeeting
                key={`${meeting.meeting_date} ${meeting.start_time} ${meeting.name}`}
                id={meeting.id}
                timeZone={project.timezone}
                initial={{ date: meeting.meeting_date, time: meeting.start_time, name: meeting.name }}
              />
              <StatusButton
                id={meeting.id}
                change={meeting.finished ? "reopen" : "done"}
                label={meeting.finished ? "Reopen meeting" : "Mark meeting as done"}
                variant={meeting.finished ? "outline" : "default"}
              />
            </>
          )
        }
      />
      {cancelled ? (
        <section className="space-y-4">
          <div className="space-y-1">
            <p className="break-words">
              <Status tone="neutral">Cancelled: {meeting.cancel_reason}</Status>
            </p>
            <p className="text-muted-foreground">Nobody is counted as missing it.</p>
          </div>
          {manages && (
            <div className="flex flex-wrap gap-2">
              <StatusButton id={meeting.id} change="held" label="It was held, take attendance" />
              <DeleteMeeting id={meeting.id} name={meeting.name} cancelled />
            </div>
          )}
        </section>
      ) : (
        <>
          {meeting.finished && <Status tone="good">{manages ? "Done. You can still change anything." : "Done"}</Status>}
          {meeting.employees.length === 0 ? (
            <EmptyState
              icon={Users}
              text={`Nobody was in this project on ${formatDay(meeting.meeting_date)}. People count from the day they are added.`}
              action={<ButtonLink href={`/projects/${project.id}/people`}>See people</ButtonLink>}
            />
          ) : (
            // A new date can change who is expected, so the list starts afresh.
            <AttendanceChecklist
              key={`${meeting.id} ${meeting.meeting_date}`}
              meetingId={meeting.id}
              employees={meeting.employees.toSorted(byName)}
              finished={meeting.finished}
              readOnly={!manages}
              own={own}
            />
          )}
          {manages ? (
            <NotesBox
              key={meeting.id}
              meetingId={meeting.id}
              initial={{ notes: meeting.notes, version: meeting.notes_version }}
            />
          ) : (
            <section className="space-y-2">
              <h2 className="text-base font-medium">Discussion notes</h2>
              <p className={meeting.notes ? "break-words whitespace-pre-wrap" : "text-muted-foreground"}>
                {meeting.notes || "Nothing written"}
              </p>
            </section>
          )}
          {manages && (
            <section className="space-y-3 border-t pt-6">
              <h2 className="text-base font-medium">Delete meeting</h2>
              <p className="text-muted-foreground">
                {expectedHere ? "Only an admin can delete a meeting you were expected at." : "Its attendance and notes go with it."}
              </p>
              {!expectedHere && <DeleteMeeting id={meeting.id} name={meeting.name} />}
            </section>
          )}
        </>
      )}
    </div>
  );
}
