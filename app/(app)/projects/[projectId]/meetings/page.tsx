import { CalendarCheck, Users } from "lucide-react";
import { getMyToday } from "@/lib/time-data";
import type { Metadata } from "next";
import Link from "next/link";
import { CancelScheduled } from "@/app/(app)/meetings/scheduled-actions";
import { StartMeetingDialog } from "@/app/(app)/meetings/start-meeting";
import { describeToday } from "@/app/(app)/meetings/today";
import { ButtonLink } from "@/components/button-link";
import { EmptyState } from "@/components/empty-state";
import { requireProjectViewer } from "@/lib/auth";
import { getProjectOverview } from "@/lib/project-home";
import { getProject } from "@/lib/projects";
import { getMeetings, MeetingTable } from "./meeting-table";

export const metadata: Metadata = { title: "Meetings" };

const RECENT = 20;

export default async function ProjectMeetingsPage({
  params,
  searchParams,
}: PageProps<"/projects/[projectId]/meetings">) {
  await requireProjectViewer();
  const project = await getProject((await params).projectId);
  const { meetings: shown } = await searchParams;
  const all = shown === "all";
  const [overview, found] = await Promise.all([
    getProjectOverview(project.id),
    // One extra shows whether there are more.
    getMeetings(project.id, all ? undefined : RECENT + 1),
  ]);
  const meetings = all ? found : found.slice(0, RECENT);

  const path = `/projects/${project.id}/meetings`;
  const canStart = overview.can_manage && !project.archived && overview.people > 0;

  return (
    <>
      {project.archived ? (
        <p className="text-muted-foreground">You can still open past meetings.</p>
      ) : (
        overview.people > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <p className="max-w-[75ch]">{describeToday(overview, (await getMyToday()).timezone)}</p>
            {canStart && (
              <div className="flex flex-wrap gap-2">
                {overview.today?.status === "not_started" && (
                  <CancelScheduled projectId={project.id} date={overview.day} about="today's meeting" />
                )}
                {/* Without a meeting today, the button at the top of the page opens the same form. */}
                {overview.today && <ButtonLink href={`${path}?start=meeting`}>Start an unscheduled meeting</ButtonLink>}
                <StartMeetingDialog projectId={project.id} timeZone={project.timezone} renderedAt={await renderTime()} />
              </div>
            )}
          </div>
        )
      )}
      {meetings.length > 0 ? (
        <MeetingTable project={project} meetings={meetings} today={overview.day} canManage={overview.can_manage} />
      ) : overview.people === 0 && !project.archived && overview.can_manage ? (
        <EmptyState
          icon={Users}
          text="Add people before starting a meeting"
          action={<ButtonLink href={`/employees/import?project=${project.id}`}>Add people</ButtonLink>}
        />
      ) : (
        <EmptyState
          icon={CalendarCheck}
          text="No meetings yet"
          action={canStart && <ButtonLink href={`${path}?start=meeting`}>Start meeting</ButtonLink>}
        />
      )}
      {found.length > meetings.length && (
        <Link href={`${path}?meetings=all`} className="link inline-flex min-h-9 items-center pointer-coarse:min-h-11">
          Show all meetings
        </Link>
      )}
    </>
  );
}

/** The clock the form starts from. The page is always rendered for one request. */
const renderTime = async () => Date.now();
