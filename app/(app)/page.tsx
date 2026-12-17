import type { Metadata } from "next";
import Link from "next/link";
import { ButtonLink } from "@/components/button-link";
import { ProjectPicker } from "@/components/project-picker";
import { requireAdmin } from "@/lib/auth";
import { formatTime, meetingName, zoneName } from "@/lib/dates";
import { chooseProject, getSchedule, type ProjectDetails } from "@/lib/projects";
import type { ListedMeeting, TodayMeeting } from "@/lib/report";
import { describeSchedule } from "@/lib/schedule";
import { createClient } from "@/lib/supabase/server";
import { startMeeting } from "./meetings/actions";
import { MeetingForm } from "./meetings/meeting-form";
import { ScheduledActions } from "./meetings/scheduled-actions";

export const metadata: Metadata = { title: "Meetings" };

const RECENT = 20;

export default async function MeetingsPage({ searchParams }: PageProps<"/">) {
  await requireAdmin();
  const params = await searchParams;
  const [today, { projects, selected }] = await Promise.all([getToday(), chooseProject(params.project)]);

  return (
    <>
      <h1 className="text-2xl font-bold">Meetings</h1>
      {projects.length > 0 && <Today meetings={today} />}
      {projects.length === 0 ? (
        <p className="text-muted">
          No projects yet.{" "}
          <Link href="/projects/new" className="text-accent underline">
            Create a project
          </Link>{" "}
          to start.
        </p>
      ) : (
        <section aria-labelledby="by-project" className="space-y-3">
          <h2 id="by-project" className="text-lg font-semibold">
            All meetings for a project
          </h2>
          <ProjectPicker projects={projects} selected={selected?.id} path="/" />
        </section>
      )}
      {selected && <ProjectMeetings key={selected.id} project={selected} all={params.meetings === "all"} />}
    </>
  );
}

async function getToday() {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("today_meetings");
  if (error) throw new Error("Could not load today's meetings", { cause: error });
  return data as unknown as TodayMeeting[];
}

const todayStatus: Record<TodayMeeting["status"], (meeting: TodayMeeting) => string> = {
  not_started: () => "Not started",
  in_progress: ({ attended }) => `In progress · ${attended} attended`,
  done: ({ attended }) => `✓ Done · ${attended} attended`,
  cancelled: ({ cancel_reason }) => `Cancelled: ${cancel_reason}`,
};

function Today({ meetings }: { meetings: TodayMeeting[] }) {
  return (
    <section aria-labelledby="today" className="max-w-xl space-y-3">
      <h2 id="today" className="text-lg font-semibold">
        Today
      </h2>
      {meetings.length === 0 ? (
        <p className="text-muted">
          No meetings are scheduled today.{" "}
          <Link href="/projects" className="text-accent underline">
            Set a project&apos;s schedule
          </Link>
        </p>
      ) : (
        <ul className="divide-y divide-line rounded-lg border border-line bg-surface">
          {meetings.map((meeting) => (
            <li key={meeting.project_id} className="space-y-2 px-4 py-3">
              <div className="break-words">
                <p className="font-semibold">
                  {meeting.project_name} <span className="font-normal">
                    · {formatTime(meeting.start_time)} {zoneName(meeting.timezone)}
                  </span>
                </p>
                <p className={meeting.status === "done" ? "text-good" : "text-muted"}>
                  {todayStatus[meeting.status](meeting)}
                </p>
              </div>
              {meeting.meeting_id ? (
                <ButtonLink href={`/meetings/${meeting.meeting_id}`}>
                  Open<span className="sr-only"> {meeting.project_name}</span>
                </ButtonLink>
              ) : (
                <ScheduledActions
                  projectId={meeting.project_id}
                  date={meeting.day}
                  label="Start"
                  about={meeting.project_name}
                  primary
                />
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

async function ProjectMeetings({ project, all }: { project: ProjectDetails; all: boolean }) {
  const supabase = await createClient();
  const [employees, schedule, listed] = await Promise.all([
    supabase
      .from("employees")
      .select("id", { count: "exact", head: true })
      .eq("project_id", project.id)
      .eq("status", "active"),
    getSchedule(project.id),
    supabase.rpc("project_meetings", { p_project_id: project.id, p_limit: all ? undefined : RECENT + 1 }),
  ]);
  if (listed.error || employees.error) {
    throw new Error("Could not load meetings", { cause: listed.error ?? employees.error });
  }
  const found = listed.data as unknown as ListedMeeting[];
  const meetings = all ? found : found.slice(0, RECENT);

  return (
    <>
      {project.archived ? (
        <p className="text-muted">This project is archived. You can still open its past meetings.</p>
      ) : employees.count === 0 ? (
        <p className="text-muted">
          No employees yet.{" "}
          <Link href={`/employees/import?project=${project.id}`} className="text-accent underline">
            Add employees
          </Link>{" "}
          before starting a meeting.
        </p>
      ) : (
        <>
          <p>
            {describeSchedule(schedule.weekdays, schedule.start_time, project.timezone)}{" "}
            <Link
              href={`/projects/${project.id}`}
              aria-label="Change the meeting schedule"
              className="inline-flex min-h-11 items-center text-accent underline"
            >
              Change
            </Link>
          </p>
          <details className="max-w-xl rounded-lg border border-line bg-surface" open={schedule.weekdays.length === 0}>
            <summary className="flex min-h-12 cursor-pointer items-center px-4 font-medium text-accent underline">
              Start an unscheduled meeting
            </summary>
            <div className="border-t border-line p-4">
              <MeetingForm
                save={startMeeting.bind(null, project.id)}
                submitLabel="Start meeting"
                pendingLabel="Opening…"
                timeZone={project.timezone}
                renderedAt={await renderTime()}
              />
            </div>
          </details>
        </>
      )}
      {meetings.length > 0 && <p className="text-sm text-muted">Times are in {zoneName(project.timezone)}.</p>}
      {meetings.length > 0 && (
        <ul
          aria-label={`Meetings for ${project.name}`}
          className="max-w-xl divide-y divide-line rounded-lg border border-line bg-surface"
        >
          {meetings.map((meeting) => (
            <MeetingItem key={meeting.id ?? meeting.meeting_date} meeting={meeting} projectId={project.id} />
          ))}
        </ul>
      )}
      {found.length > meetings.length && (
        <Link
          href={`/?project=${project.id}&meetings=all`}
          className="inline-flex min-h-11 items-center text-accent underline"
        >
          Show all meetings
        </Link>
      )}
    </>
  );
}

/** The clock the form starts from. The page is always rendered for one request. */
const renderTime = async () => Date.now();

function MeetingItem({ meeting, projectId }: { meeting: ListedMeeting; projectId: string }) {
  const when = meetingName(meeting.meeting_date, meeting.start_time);
  if (meeting.id === null) {
    return (
      <li className="px-4 py-3">
        <p>{when}</p>
        <p className="pb-2 text-sm font-medium text-danger">! Not recorded</p>
        <ScheduledActions projectId={projectId} date={meeting.meeting_date} label="Record attendance" about={when} />
      </li>
    );
  }
  return (
    <li className="px-4 py-2">
      <Link
        href={`/meetings/${meeting.id}`}
        prefetch={false}
        className="flex min-h-11 items-center break-words text-accent underline"
      >
        {meeting.name}
      </Link>
      <p className="text-sm break-words text-muted">
        {meeting.name !== when && `${when} · `}
        {meeting.status === "cancelled" ? `Cancelled: ${meeting.cancel_reason}` : `${meeting.attended} attended`}
      </p>
      {meeting.notes_preview && <p className="truncate text-sm">{meeting.notes_preview}</p>}
    </li>
  );
}
