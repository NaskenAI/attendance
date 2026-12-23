import { DataTable, RowLink, type Row } from "@/components/data-table";
import { Status } from "@/components/status";
import { ScheduledActions } from "@/app/(app)/meetings/scheduled-actions";
import { meetingName, zoneName } from "@/lib/dates";
import type { ProjectDetails } from "@/lib/projects";
import type { ListedMeeting } from "@/lib/report";
import { createClient } from "@/lib/database/server";

/** A project's meetings, newest first, with scheduled dates nobody recorded. */
export async function getMeetings(projectId: string, limit?: number) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("project_meetings", { p_project_id: projectId, p_limit: limit });
  if (error) throw new Error("Could not load meetings", { cause: error });
  return data as unknown as ListedMeeting[];
}

type Props = {
  project: ProjectDetails;
  meetings: ListedMeeting[];
  /** Today in the project's timezone. */
  today: string;
  canManage: boolean;
};

export function MeetingTable({ project, meetings, today, canManage }: Props) {
  return (
    <DataTable
      caption={`Meetings for ${project.name}`}
      sorted={0}
      columns={[
        { label: `Meeting (${zoneName(project.timezone)})`, sort: "desc" },
        { label: "Status", wide: true },
        { label: "Attendance", numeric: true, sort: "asc" },
      ]}
      rows={meetings.map((meeting) => meetingRow(meeting, project.id, today, canManage))}
    />
  );
}

function meetingRow(meeting: ListedMeeting, projectId: string, today: string, canManage: boolean): Row {
  const when = meetingName(meeting.meeting_date, meeting.start_time);
  const order = `${meeting.meeting_date} ${meeting.start_time}`;
  if (meeting.id === null) {
    return {
      key: meeting.meeting_date,
      values: [order, null, null],
      cells: [
        when,
        <div key="status" className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <Status tone="danger">Not recorded</Status>
          {canManage && (
            <ScheduledActions projectId={projectId} date={meeting.meeting_date} label="Record" about={when} />
          )}
        </div>,
        null,
      ],
    };
  }
  // Until today's meeting is done, its rate would only look low.
  const counts = meeting.status === "held" && meeting.expected > 0 && (meeting.finished || meeting.meeting_date !== today);
  const percent = counts ? Math.round((meeting.attended / meeting.expected) * 100) : null;
  return {
    key: meeting.id,
    opens: true,
    values: [order, null, percent],
    cells: [
      <>
        <RowLink href={`/meetings/${meeting.id}`}>{meeting.name}</RowLink>
        {meeting.name !== when && <span className="block text-xs text-muted-foreground">{when}</span>}
        {meeting.notes_preview && <span className="line-clamp-1 text-xs text-muted-foreground">{meeting.notes_preview}</span>}
      </>,
      <MeetingStatus key="status" meeting={meeting} isToday={meeting.meeting_date === today} />,
      percent === null ? null : `${percent}%`,
    ],
  };
}

function MeetingStatus({ meeting, isToday }: { meeting: ListedMeeting; isToday: boolean }) {
  if (meeting.status === "cancelled") return <Status tone="neutral">Cancelled: {meeting.cancel_reason}</Status>;
  const counts = `${meeting.attended} of ${meeting.expected} attended`;
  if (meeting.finished) return <Status tone="good">Done, {counts}</Status>;
  // Few people mark an old meeting as done, and its attendance counts all the same.
  return isToday ? <Status tone="neutral">In progress, {counts}</Status> : <Status tone="good">Held, {counts}</Status>;
}
