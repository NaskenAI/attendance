import type { Metadata } from "next";
import { ProjectWorkBoard } from "@/app/(app)/projects/[projectId]/work/board";
import { requireEmployee } from "@/lib/auth";
import { getMyAccount } from "@/lib/my-account";
import { parseWorkFilter } from "@/lib/work";

export const metadata: Metadata = { title: "Work" };

/** The work items and blockers of the employee's own project that they can see, with New work item and Raise a blocker. */
export default async function MyProjectWorkPage({ searchParams }: PageProps<"/my/project/work">) {
  const profile = await requireEmployee();
  const account = await getMyAccount();
  return (
    <ProjectWorkBoard
      project={{ id: account.project_id, archived: false }}
      filter={parseWorkFilter(await searchParams)}
      path="/my/project/work"
      // The download is a manager's: it lists everything, not only what an employee can see.
      download={false}
      // A tech lead sees every item in the project, so the note is only for the others.
      note={profile.lead?.project_id === account.project_id ? undefined : "Work items you asked for or were asked to do. Blockers are the whole team's."}
    />
  );
}
