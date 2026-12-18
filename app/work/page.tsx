import { ListChecks } from "lucide-react";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { requireMember } from "@/lib/auth";
import { getAskable, getMyWork } from "@/lib/work-data";
import { NewWorkItem, RaiseBlocker } from "./forms";
import { BlockerTable, ItemTable } from "./work-tables";

export const metadata: Metadata = { title: "My work" };

/** Only what is assigned or escalated to the viewer, what they wait on, and their projects' blockers. */
export default async function MyWorkPage() {
  const profile = await requireMember();
  const [work, askable] = await Promise.all([getMyWork(), getAskable()]);
  const manager = profile.role !== "employee";
  const canAsk = askable.length > 0;
  return (
    <div className="space-y-8">
      <PageHeader
        title="My work"
        description="What people asked you for, what you're waiting on, and what is stuck. For any request, not only code."
        actions={
          canAsk && (
            <div className="flex flex-wrap gap-2">
              <RaiseBlocker projects={askable} />
              <NewWorkItem projects={askable} />
            </div>
          )
        }
      />
      <Part title={`Assigned to me (${work.assigned.length})`}>
        {work.assigned.length > 0 ? <ItemTable caption="Assigned to me" items={work.assigned} show="creator" /> : <EmptyState icon={ListChecks} text="Nobody is waiting on you" />}
      </Part>
      {manager && (
        <Part title={`Escalated (${work.escalated.length})`}>
          {work.escalated.length > 0 ? (
            <ItemTable caption="Escalated to me" items={work.escalated} show="both" />
          ) : (
            <p className="text-muted-foreground">Nothing in your projects is overdue.</p>
          )}
        </Part>
      )}
      <Part title={`I'm waiting on (${work.waiting_on.length})`}>
        {work.waiting_on.length > 0 ? (
          <ItemTable caption="I'm waiting on" items={work.waiting_on} show="assignee" />
        ) : (
          <p className="text-muted-foreground">You aren&apos;t waiting on anyone.</p>
        )}
      </Part>
      <Part title={`Blockers (${work.blockers.length})`}>
        {work.blockers.length > 0 ? (
          <BlockerTable caption="Open blockers in my projects" blockers={work.blockers} />
        ) : (
          <p className="text-muted-foreground">Nothing is blocked in your projects.</p>
        )}
      </Part>
    </div>
  );
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <h2 className="text-base font-medium">{title}</h2>
      {children}
    </section>
  );
}
