import { ProjectTabs } from "@/app/(app)/projects/[projectId]/project-tabs";
import { PageHeader } from "@/components/page-header";
import { requireEmployee } from "@/lib/auth";
import { getMyAccount } from "@/lib/my-account";
import { getMyProject } from "@/lib/project-home";
import { isReportEmailReady } from "@/lib/report-emails";
import { asSentence, scheduleSentence } from "@/lib/schedule";
import { isTeamEmailReady } from "@/lib/team-email";

/**
 * An employee's project: their work, reviews, weekly reports, files and calendar, as tabs. A tech
 * lead's level adds the project's own pages. Each page checks access again.
 */
export default async function MyProjectLayout({ children }: { children: React.ReactNode }) {
  const profile = await requireEmployee();
  const [account, project] = await Promise.all([getMyAccount(), getMyProject()]);
  return (
    <>
      <PageHeader
        help="myProject"
        title={account.project_name}
        description={[project.description && asSentence(project.description), scheduleSentence(project.weekdays, project.start_time, account.timezone)]
          .filter(Boolean)
          .join(" ")}
      />
      <ProjectTabs
        projectId={account.project_id}
        canManage={profile.lead?.level === "manage"}
        email={isTeamEmailReady() || isReportEmailReady()}
        own={{ lead: profile.lead?.project_id === account.project_id }}
      />
      {children}
    </>
  );
}
