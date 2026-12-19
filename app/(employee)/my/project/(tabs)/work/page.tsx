import type { Metadata } from "next";
import { ProjectWorkBoard } from "@/app/(app)/projects/[projectId]/work/board";
import { PageTip } from "@/components/page-tip";
import { requireEmployee } from "@/lib/auth";
import { getMyAccount } from "@/lib/my-account";
import { parseWorkFilter } from "@/lib/work";

export const metadata: Metadata = { title: "Work" };

/**
 * An employee's one place for work: what waits on them, what they asked, the team's blockers and the history,
 * with New work item and Raise a blocker. A tech lead also sees the rest of the team's open items.
 */
export default async function MyProjectWorkPage({ searchParams }: PageProps<"/my/project/work">) {
  const profile = await requireEmployee();
  const account = await getMyAccount();
  return (
    <>
      <PageTip id="project-work" />
      <ProjectWorkBoard
        project={{ id: account.project_id, archived: false }}
        filter={parseWorkFilter(await searchParams)}
        path="/my/project/work"
        // The download is a manager's: it lists everything, not only what an employee can see.
        download={false}
        mine={{ me: profile.id, lead: profile.lead?.project_id === account.project_id ? profile.lead.level : null }}
      />
    </>
  );
}
