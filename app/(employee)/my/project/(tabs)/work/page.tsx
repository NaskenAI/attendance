import type { Metadata } from "next";
import { ProjectWorkBoard } from "@/app/(app)/projects/[projectId]/work/board";
import { requireEmployee } from "@/lib/auth";
import { getMyAccount } from "@/lib/my-account";
import { parseWorkFilter } from "@/lib/work";

export const metadata: Metadata = { title: "Work" };

/** The work items and blockers of the employee's own project that they can see, with New work item and Raise a blocker. */
export default async function MyProjectWorkPage({ searchParams }: PageProps<"/my/project/work">) {
  await requireEmployee();
  const account = await getMyAccount();
  return (
    <ProjectWorkBoard
      project={{ id: account.project_id, archived: false }}
      filter={parseWorkFilter(await searchParams)}
      path="/my/project/work"
      // The download is a manager's: it lists everything, not only what an employee can see.
      download={false}
    />
  );
}
