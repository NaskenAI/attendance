import { notFound } from "next/navigation";
import { ListChecks } from "lucide-react";
import type { Metadata } from "next";
import { NewWorkItem, RaiseBlocker } from "@/app/work/forms";
import { BlockerTable, ItemTable } from "@/app/work/work-tables";
import { ListPart } from "@/components/list-part";
import { MarkAllRead } from "@/components/unread";
import { getUnread } from "@/lib/attention-data";
import { EmptyState } from "@/components/empty-state";
import { isViewOnlyGuest } from "@/lib/access";
import { requireProjectViewer } from "@/lib/auth";
import { getProject } from "@/lib/projects";
import { parseWorkFilter, workStates } from "@/lib/work";
import { getAskable, getProjectWork, getWorkHistory, getWorkPeople } from "@/lib/work-data";
import { WorkFilters } from "./filters";

export const metadata: Metadata = { title: "Work" };

/** The project's open and overdue items, its blockers, and the whole history with filters. */
export default async function ProjectWorkPage({ params, searchParams }: PageProps<"/projects/[projectId]/work">) {
  await requireProjectViewer();
  const project = await getProject((await params).projectId);
  // Work is the project's own team's: not for a tech lead viewing it.
  if (await isViewOnlyGuest(project.id)) notFound();
  const filter = parseWorkFilter(await searchParams);
  const [board, history, people, askable] = await Promise.all([
    getProjectWork(project.id, filter.from, filter.to),
    getWorkHistory(project.id, filter),
    getWorkPeople(project.id),
    getAskable(),
  ]);
  const here = askable.filter(({ id }) => id === project.id);
  const overdue = board.open.filter(({ overdue: late }) => late);
  const [unread, unreadBlockers] = await Promise.all([
    getUnread("work_item", [...board.open, ...history].map(({ id }) => id)),
    getUnread("blocker", [...board.blockers, ...board.resolved].map(({ id }) => id)),
  ]);
  const unreadIn = (list: { id: string }[], set = unread) => [...new Set(list.map(({ id }) => id).filter((id) => set.has(id)))];
  const path = `/projects/${project.id}/work`;
  const download = new URLSearchParams(Object.entries(filter).filter((entry): entry is [string, string] => Boolean(entry[1])));

  return (
    <>
      {here.length > 0 && !project.archived && (
        <div className="flex flex-wrap gap-2">
          <NewWorkItem projects={here} />
          <RaiseBlocker projects={here} />
        </div>
      )}
      <ListPart title={`Overdue (${overdue.length})`} action={<MarkAllRead kind="work_item" ids={unreadIn(overdue)} />}>
        {overdue.length > 0 ? <ItemTable caption="Overdue work items" items={overdue} show="both" unread={unread} /> : <p className="text-muted-foreground">Nothing is overdue. Items not done by their due date show here.</p>}
      </ListPart>
      <ListPart title={`Open (${board.open.length})`} action={<MarkAllRead kind="work_item" ids={unreadIn(board.open)} />}>
        {board.open.length > 0 ? <ItemTable caption="Open work items" items={board.open} show="both" unread={unread} /> : <EmptyState icon={ListChecks} text="No open work items. Press New work item to ask someone on this project for something." />}
      </ListPart>
      <ListPart title={`Blockers (${board.blockers.length})`} action={<MarkAllRead kind="blocker" ids={unreadIn(board.blockers, unreadBlockers)} />}>
        {board.blockers.length > 0 ? <BlockerTable caption="Open blockers" blockers={board.blockers} unread={unreadBlockers} /> : <p className="text-muted-foreground">Nothing is blocked. Press Raise a blocker when something is stuck.</p>}
      </ListPart>
      <ListPart title={`Resolved (${board.resolved.length})`}>
        {board.resolved.length > 0 ? (
          <BlockerTable caption="Resolved blockers" blockers={board.resolved} resolved unread={unreadBlockers} />
        ) : (
          <p className="text-muted-foreground">No blockers were resolved{filter.from || filter.to ? " in this period" : ""}.</p>
        )}
      </ListPart>
      <section id="history" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-x-4">
          <h2 className="text-base font-medium">History ({history.length})</h2>
          <a href={`${path}/export?${download}`} download className="link flex min-h-9 items-center pointer-coarse:min-h-11">
            Download CSV
          </a>
        </div>
        <WorkFilters
          path={path}
          count={history.length}
          filter={filter}
          people={people.map(({ id, name }) => ({ value: id, label: name }))}
          states={[...Object.entries(workStates).map(([value, { label }]) => ({ value, label })), { value: "overdue", label: "Overdue" }]}
        />
        <p className="text-xs text-muted-foreground">Person means who asked or who was asked. The period is when anything happened to the item. Nothing is ever deleted.</p>
        {history.length > 0 ? <ItemTable caption="Work item history" items={history} show="both" unread={unread} /> : <p className="text-muted-foreground">No work items match. Change the filters above to see more.</p>}
      </section>
    </>
  );
}
