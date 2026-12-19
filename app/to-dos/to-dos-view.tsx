import { redirect } from "next/navigation";
import { PageHeader } from "@/components/page-header";
import { ToDoSharing, ToDoTab } from "@/app/work/_to-dos/to-do-page";
import { requireMember } from "@/lib/auth";

/**
 * An employee's private to-dos, on their own now that work is in their project's Work tab.
 * Managers and the Owner keep them as a tab of My work.
 */
export async function ToDosView({ view }: { view: "mine" | "shared" }) {
  const profile = await requireMember();
  if (profile.role !== "employee") redirect(view === "shared" ? "/work?tab=to-dos&view=shared" : "/work?tab=to-dos");
  return (
    <>
      <PageHeader help="toDos" title="My to-dos" actions={<ToDoSharing employee />} />
      <ToDoTab view={view} employee base="/to-dos" />
    </>
  );
}
