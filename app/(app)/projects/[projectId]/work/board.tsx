import { ListChecks } from "lucide-react";
import Link from "next/link";
import { NewWorkItem, RaiseBlocker } from "@/app/work/forms";
import { BlockerTable, ItemTable } from "@/app/work/work-tables";
import { EmptyState } from "@/components/empty-state";
import { ListPart } from "@/components/list-part";
import { MarkAllRead } from "@/components/unread";
import { getUnread } from "@/lib/attention-data";
import { workStates, type WorkFilter } from "@/lib/work";
import { getAskable, getProjectWork, getWorkHistory, getWorkPeople } from "@/lib/work-data";
import { WorkFilters } from "./filters";

type Props = {
  project: { id: string; archived: boolean };
  filter: WorkFilter;
  /** The page it is on: a project's Work tab, for managers or for its own employees. */
  path: string;
  /** Whether the history can be downloaded from here. */
  download?: boolean;
  /** One quiet line above Overdue, such as what an employee sees of it. */
  note?: string;
};

/**
 * A project's open and overdue items, its blockers, and the whole history with filters. Each person
 * sees only the items the database lets them see.
 */
export async function ProjectWorkBoard({ project, filter, path, download = true, note }: Props) {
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
  const query = new URLSearchParams(Object.entries(filter).filter((entry): entry is [string, string] => Boolean(entry[1])));

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        {here.length > 0 && !project.archived && (
          <div className="flex flex-wrap gap-2">
            <NewWorkItem projects={here} />
            <RaiseBlocker projects={here} />
          </div>
        )}
        {/* What involves the viewer themselves is on My work; this is the team's board. */}
        <Link href="/work" className="link ml-auto inline-flex min-h-9 items-center text-sm pointer-coarse:min-h-11">
          My work
        </Link>
      </div>
      {note && <p className="text-xs text-muted-foreground">{note}</p>}
      <ListPart title={`Overdue (${overdue.length})`} action={<MarkAllRead kind="work_item" ids={unreadIn(overdue)} />}>
        {overdue.length > 0 ? <ItemTable caption="Overdue work items" items={overdue} show="both" unread={unread} /> : <p className="text-muted-foreground">Nothing is overdue. Items not done by their due date show here.</p>}
      </ListPart>
      <ListPart title={`Open (${board.open.length})`} action={<MarkAllRead kind="work_item" ids={unreadIn(board.open)} />}>
        {board.open.length > 0 ? <ItemTable caption="Open work items" items={board.open} show="both" unread={unread} /> : <EmptyState icon={ListChecks} text="No open work items. Press New work item to ask someone on this project for something." />}
      </ListPart>
      <ListPart id="blockers" title={`Blockers (${board.blockers.length})`} action={<MarkAllRead kind="blocker" ids={unreadIn(board.blockers, unreadBlockers)} />}>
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
          {download && (
            <a href={`${path}/export?${query}`} download className="link flex min-h-9 items-center pointer-coarse:min-h-11">
              Download CSV
            </a>
          )}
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
