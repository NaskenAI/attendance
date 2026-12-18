import { ListChecks } from "lucide-react";
import type { Metadata } from "next";
import { EmptyState } from "@/components/empty-state";
import { HowThisPageWorks } from "@/components/how-this-page-works";
import { ListPart } from "@/components/list-part";
import { PageHeader } from "@/components/page-header";
import { PageTip } from "@/components/page-tip";
import { MarkAllRead } from "@/components/unread";
import { getUnread } from "@/lib/attention-data";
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
  const items = [...work.assigned, ...work.escalated, ...work.waiting_on];
  const [unread, unreadBlockers] = await Promise.all([getUnread("work_item", items.map(({ id }) => id)), getUnread("blocker", work.blockers.map(({ id }) => id))]);
  const unreadIn = (list: { id: string }[]) => list.map(({ id }) => id).filter((id) => unread.has(id));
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
      <HowThisPageWorks part="work" />
      <PageTip id="work" />
      <ListPart title={`Assigned to me (${work.assigned.length})`} action={<MarkAllRead kind="work_item" ids={unreadIn(work.assigned)} />}>
        {work.assigned.length > 0 ? (
          <ItemTable caption="Assigned to me" items={work.assigned} show="creator" unread={unread} />
        ) : (
          <EmptyState icon={ListChecks} text="Nobody is waiting on you. When someone asks you for something, it shows here." />
        )}
      </ListPart>
      {manager && (
        <ListPart title={`Escalated (${work.escalated.length})`} action={<MarkAllRead kind="work_item" ids={unreadIn(work.escalated)} />}>
          {work.escalated.length > 0 ? (
            <ItemTable caption="Escalated to me" items={work.escalated} show="both" unread={unread} />
          ) : (
            <p className="text-muted-foreground">Nothing in your projects is overdue. Items not done by their due date show here.</p>
          )}
        </ListPart>
      )}
      <ListPart title={`I'm waiting on (${work.waiting_on.length})`} action={<MarkAllRead kind="work_item" ids={unreadIn(work.waiting_on)} />}>
        {work.waiting_on.length > 0 ? (
          <ItemTable caption="I'm waiting on" items={work.waiting_on} show="assignee" unread={unread} />
        ) : (
          <p className="text-muted-foreground">You aren&apos;t waiting on anyone. Press New work item to ask someone for something.</p>
        )}
      </ListPart>
      <ListPart title={`Blockers (${work.blockers.length})`} action={<MarkAllRead kind="blocker" ids={work.blockers.map(({ id }) => id).filter((id) => unreadBlockers.has(id))} />}>
        {work.blockers.length > 0 ? (
          <BlockerTable caption="Open blockers in my projects" blockers={work.blockers} unread={unreadBlockers} />
        ) : (
          <p className="text-muted-foreground">Nothing is blocked in your projects. Press Raise a blocker when something is stuck.</p>
        )}
      </ListPart>
    </div>
  );
}
