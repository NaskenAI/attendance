import { ListChecks } from "lucide-react";
import type { Metadata } from "next";
import { EmptyState } from "@/components/empty-state";
import { ListPart } from "@/components/list-part";
import { PageHeader } from "@/components/page-header";
import { PageTip } from "@/components/page-tip";
import { Tabs } from "@/components/tabs";
import { MarkAllRead } from "@/components/unread";
import { getUnread } from "@/lib/attention-data";
import { requireMember } from "@/lib/auth";
import { getPeopleToShareWith, getSharing } from "@/lib/sharing-data";
import { getClock, getMyToday } from "@/lib/time-data";
import { getAskable, getMyWork } from "@/lib/work-data";
import { ToDoSharingButton } from "./_to-dos/sharing-button";
import { ToDos } from "./_to-dos/to-dos";
import { NewWorkItem, RaiseBlocker } from "./forms";
import { BlockerTable, ItemTable } from "./work-tables";

export const metadata: Metadata = { title: "My work" };

const tabs = { "asked-of-me": "Asked of me", "i-asked": "I asked", blockers: "Blockers", "to-dos": "My to-dos" } as const;
type Tab = keyof typeof tabs;

/** What people asked of the viewer, what they asked of others, blockers in their projects, and their private to-dos. */
export default async function MyWorkPage({ searchParams }: PageProps<"/work">) {
  const profile = await requireMember();
  const query = await searchParams;
  const tab: Tab = typeof query.tab === "string" && query.tab in tabs ? (query.tab as Tab) : "asked-of-me";
  const [work, askable] = await Promise.all([getMyWork(), getAskable()]);
  const manager = profile.role !== "employee";
  const canAsk = askable.length > 0;
  const items = [...work.assigned, ...work.escalated, ...work.waiting_on];
  const [unread, unreadBlockers] = await Promise.all([getUnread("work_item", items.map(({ id }) => id)), getUnread("blocker", work.blockers.map(({ id }) => id))]);
  const unreadIn = (list: { id: string }[]) => list.map(({ id }) => id).filter((id) => unread.has(id));
  const counts: Record<Tab, number | null> = {
    "asked-of-me": work.assigned.length + (manager ? work.escalated.length : 0),
    "i-asked": work.waiting_on.length,
    blockers: work.blockers.length,
    "to-dos": null,
  };
  return (
    <>
      <PageHeader help="work"
        title="My work"
        actions={
          tab === "to-dos" ? (
            <ToDoSharing employee={profile.role === "employee"} />
          ) : (
            canAsk && (
              <div className="flex flex-wrap gap-2">
                <RaiseBlocker projects={askable} />
                <NewWorkItem projects={askable} />
              </div>
            )
          )
        }
      />
      <PageTip id="work" />
      <Tabs
        label="My work"
        tabs={Object.entries(tabs).map(([key, label]) => ({
          href: key === "asked-of-me" ? "/work" : `/work?tab=${key}`,
          label: counts[key as Tab] === null ? label : `${label} (${counts[key as Tab]})`,
          current: key === tab,
        }))}
      />
      {tab === "asked-of-me" && (
        <>
          <ListPart title="Assigned to me" action={<MarkAllRead kind="work_item" ids={unreadIn(work.assigned)} />}>
            {work.assigned.length > 0 ? (
              <ItemTable caption="Assigned to me" items={work.assigned} show="creator" unread={unread} />
            ) : (
              <EmptyState icon={ListChecks} text="Nobody is waiting on you. When someone asks you for something, it shows here." />
            )}
          </ListPart>
          {manager && (
            <ListPart title="Escalated" action={<MarkAllRead kind="work_item" ids={unreadIn(work.escalated)} />}>
              {work.escalated.length > 0 ? (
                <ItemTable caption="Escalated to me" items={work.escalated} show="both" unread={unread} />
              ) : (
                <p className="text-muted-foreground">Nothing in your projects is overdue. Items not done by their due date show here.</p>
              )}
            </ListPart>
          )}
        </>
      )}
      {tab === "i-asked" && (
        <ListPart title="I'm waiting on" action={<MarkAllRead kind="work_item" ids={unreadIn(work.waiting_on)} />}>
          {work.waiting_on.length > 0 ? (
            <ItemTable caption="I'm waiting on" items={work.waiting_on} show="assignee" unread={unread} />
          ) : (
            <p className="text-muted-foreground">You aren&apos;t waiting on anyone. Press New work item to ask someone for something.</p>
          )}
        </ListPart>
      )}
      {tab === "blockers" && (
        <ListPart title="Open blockers in my projects" action={<MarkAllRead kind="blocker" ids={work.blockers.map(({ id }) => id).filter((id) => unreadBlockers.has(id))} />}>
          {work.blockers.length > 0 ? (
            <BlockerTable caption="Open blockers in my projects" blockers={work.blockers} unread={unreadBlockers} />
          ) : (
            <p className="text-muted-foreground">Nothing is blocked in your projects. Press Raise a blocker when something is stuck.</p>
          )}
        </ListPart>
      )}
      {tab === "to-dos" && <ToDoTab view={query.view === "shared" ? "shared" : "mine"} employee={profile.role === "employee"} />}
    </>
  );
}

async function ToDoTab({ view, employee }: { view: "mine" | "shared"; employee: boolean }) {
  const [{ today }, { projects }, usual, people] = await Promise.all([getMyToday(), getClock(), getSharing("to_do"), getPeopleToShareWith()]);
  return <ToDos view={view} today={today} projects={projects} sharing={{ people, hasTeam: employee, usual: usual.sharing }} />;
}

async function ToDoSharing({ employee }: { employee: boolean }) {
  const [usual, people] = await Promise.all([getSharing("to_do"), getPeopleToShareWith()]);
  return <ToDoSharingButton people={people} hasTeam={employee} initial={usual} />;
}
