import { StartScheduled } from "@/app/(app)/meetings/scheduled-actions";
import { ButtonLink } from "@/components/button-link";
import { PageHeader } from "@/components/page-header";
import { PageHelp } from "@/components/page-help";
import { homeCrumb } from "@/lib/access";
import { requireProjectViewer } from "@/lib/auth";
import { getProjectOverview, type ProjectOverview } from "@/lib/project-home";
import { getProject } from "@/lib/projects";
import { isReportEmailReady } from "@/lib/report-emails";
import { asSentence, scheduleSentence } from "@/lib/schedule";
import { isTeamEmailReady } from "@/lib/team-email";
import { ProjectHelp } from "./project-help";
import { ProjectTabs } from "./project-tabs";

/** Each page under this one checks access again: a layout check alone is not enough. */
export default async function ProjectLayout({ params, children }: LayoutProps<"/projects/[projectId]">) {
  const profile = await requireProjectViewer();
  const project = await getProject((await params).projectId);
  const overview = await getProjectOverview(project.id);
  const about = [
    project.archived && "This project is archived.",
    project.description && asSentence(project.description),
    scheduleSentence(overview.weekdays, overview.start_time, overview.timezone),
  ];
  return (
    <>
      <PageHeader
        title={project.name}
        help={
          <ProjectHelp
            projectId={project.id}
            panels={
              profile.role === "employee"
                ? { "": <PageHelp part="leadProject" /> }
                : {
                    "": <PageHelp part="projects" />,
                    people: <PageHelp part="people" />,
                    work: <PageHelp part="projectWork" />,
                    reports: <PageHelp part="reports" />,
                    settings: <PageHelp part="projectSettings" />,
                  }
            }
          />
        }
        crumbs={[await homeCrumb()]}
        description={about.filter(Boolean).join(" ")}
        actions={!project.archived && overview.people > 0 && <MeetingAction project={overview} />}
      />
      <ProjectTabs projectId={project.id} canManage={overview.can_manage} email={isTeamEmailReady() || isReportEmailReady()} />
      {children}
    </>
  );
}

/** Opens today's meeting, starts the scheduled one, or asks for the details of another. */
function MeetingAction({ project: { id, name, can_manage, day, today } }: { project: ProjectOverview }) {
  if (today?.meeting_id) {
    return (
      <ButtonLink href={`/meetings/${today.meeting_id}`} variant="default">
        Open today&apos;s meeting
      </ButtonLink>
    );
  }
  if (!can_manage) return null;
  if (today) return <StartScheduled projectId={id} date={day} label="Start meeting" about={name} variant="default" />;
  return (
    <ButtonLink href={`/projects/${id}/meetings?start=meeting`} variant="default">
      Start meeting
    </ButtonLink>
  );
}
