import type { Metadata } from "next";
import Link from "next/link";
import { startMeeting } from "@/app/(app)/meetings/actions";
import { MeetingForm } from "@/app/(app)/meetings/meeting-form";
import { CancelScheduled } from "@/app/(app)/meetings/scheduled-actions";
import { describeToday } from "@/app/(app)/meetings/today";
import { requireAdmin } from "@/lib/auth";
import { getProjectOverview } from "@/lib/project-home";
import { getProject } from "@/lib/projects";
import { getMeetings, MeetingTable } from "./meeting-table";

export const metadata: Metadata = { title: "Meetings" };

const RECENT = 20;

export default async function ProjectMeetingsPage({
  params,
  searchParams,
}: PageProps<"/projects/[projectId]/meetings">) {
  await requireAdmin();
  const project = await getProject((await params).projectId);
  const { meetings: shown, start } = await searchParams;
  const all = shown === "all";
  const [overview, found] = await Promise.all([
    getProjectOverview(project.id),
    // One extra shows whether there are more.
    getMeetings(project.id, all ? undefined : RECENT + 1),
  ]);
  const meetings = all ? found : found.slice(0, RECENT);

  return (
    <>
      {project.archived ? (
        <p className="text-muted">You can still open past meetings.</p>
      ) : overview.people === 0 ? (
        <p className="text-muted">
          No employees yet.{" "}
          <Link href={`/employees/import?project=${project.id}`} className="text-accent underline">
            Add employees
          </Link>{" "}
          before starting a meeting.
        </p>
      ) : (
        <>
          <div>
            <p className="max-w-[75ch]">{describeToday(overview)}</p>
            {overview.today?.status === "not_started" && (
              <CancelScheduled projectId={project.id} date={overview.day} about="today's meeting" />
            )}
          </div>
          <details className="max-w-xl rounded-lg border border-line bg-surface" open={start === "meeting" || overview.weekdays.length === 0}>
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
      {meetings.length > 0 ? (
        <MeetingTable project={project} meetings={meetings} today={overview.day} />
      ) : (
        <p className="text-muted">No meetings yet.</p>
      )}
      {found.length > meetings.length && (
        <Link
          href={`/projects/${project.id}/meetings?meetings=all`}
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
