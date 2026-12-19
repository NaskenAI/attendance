import { ListChecks } from "lucide-react";
import Link from "next/link";
import { NewWorkItem, RaiseBlocker } from "@/app/work/forms";
import { BlockerTable, ItemTable } from "@/app/work/work-tables";
import { EmptyState } from "@/components/empty-state";
import { ListPart } from "@/components/list-part";
import { MarkAllRead } from "@/components/unread";
import { getUnread } from "@/lib/attention-data";
import { overdueFirst, workStates, type WorkFilter, type WorkItem } from "@/lib/work";
import { getAskable, getProjectWork, getWorkHistory, getWorkPeople } from "@/lib/work-data";
import { WorkFilters } from "./filters";

type Props = {
  project: { id: string; archived: boolean };
  filter: WorkFilter;
  /** The page it is on: a project's Work tab, for managers or for its own employees. */
  path: string;
  /** Whether the history can be downloaded from here. */
  download?: boolean;
  /**
   * For an employee on their own project, where this is their one place for work: what waits on them
   * and what they asked come first, and a tech lead also gets the rest of the team's open items.
   */
  mine?: { me: string; lead: "view" | "manage" | null };
};

/**
 * A project's open and overdue items, its blockers, and the whole history with filters. Each person
 * sees only the items the database lets them see.
 */
export async function ProjectWorkBoard({ project, filter, path, download = true, mine }: Props) {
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
        {/* What involves a manager themselves, across projects, is on My work; this is the team's board. */}
        {!mine && (
          <Link href="/work" className="link ml-auto inline-flex min-h-9 items-center text-sm pointer-coarse:min-h-11">
            My work
          </Link>
        )}
      </div>
      {mine ? (
        <MyOpenItems open={board.open} unread={unread} {...mine} />
      ) : (
        <>
          <ListPart title={`Overdue (${overdue.length})`} action={<MarkAllRead kind="work_item" ids={unreadIn(overdue)} />}>
            {overdue.length > 0 ? <ItemTable caption="Overdue work items" items={overdue} show="both" unread={unread} /> : <p className="text-muted-foreground">Nothing is overdue. Items not done by their due date show here.</p>}
          </ListPart>
          <ListPart title={`Open (${board.open.length})`} action={<MarkAllRead kind="work_item" ids={unreadIn(board.open)} />}>
            {board.open.length > 0 ? <ItemTable caption="Open work items" items={board.open} show="both" unread={unread} /> : <EmptyState icon={ListChecks} text="No open work items. Press New work item to ask someone on this project for something." />}
          </ListPart>
        </>
      )}
      <ListPart id="blockers" title={`Blockers (${board.blockers.length})`} action={<MarkAllRead kind="blocker" ids={unreadIn(board.blockers, unreadBlockers)} />}>
        {board.blockers.length > 0 ? <BlockerTable caption="Open blockers" blockers={board.blockers} unread={unreadBlockers} /> : <p className="text-muted-foreground">Nothing is blocked. Press Raise a blocker when something is stuck.</p>}
      </ListPart>
      <ListPart id="resolved" title={`Resolved (${board.resolved.length})`}>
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

/** An employee's open items in sections: what waits on them, what they asked, and for a tech lead the rest. Overdue first in each. */
function MyOpenItems({ open, unread, me, lead }: { open: WorkItem[]; unread: Set<string>; me: string; lead: "view" | "manage" | null }) {
  const waiting = overdueFirst(open.filter((item) => item.assignee_id === me));
  const asked = overdueFirst(open.filter((item) => item.created_by === me && item.assignee_id !== me));
  const team = overdueFirst(open.filter((item) => item.assignee_id !== me && item.created_by !== me));
  const unreadIn = (list: WorkItem[]) => list.map(({ id }) => id).filter((id) => unread.has(id));
  return (
    <>
      <ListPart id="waiting-on-me" title={`Waiting on me (${waiting.length})`} action={<MarkAllRead kind="work_item" ids={unreadIn(waiting)} />}>
        {waiting.length > 0 ? <ItemTable caption="Waiting on me" items={waiting} show="creator" unread={unread} /> : <EmptyState icon={ListChecks} text="Nobody is waiting on you." />}
      </ListPart>
      <ListPart id="i-asked" title={`I asked (${asked.length})`} action={<MarkAllRead kind="work_item" ids={unreadIn(asked)} />}>
        {asked.length > 0 ? <ItemTable caption="I asked" items={asked} show="assignee" unread={unread} /> : <p className="text-muted-foreground">You haven&apos;t asked anyone for anything.</p>}
      </ListPart>
      {lead && (
        <ListPart id="team-open" title={`Team's open items (${team.length})`} action={<MarkAllRead kind="work_item" ids={unreadIn(team)} />}>
          {team.length > 0 ? (
            <ItemTable caption="Team's open items" items={team} show="both" unread={unread} />
          ) : (
            <p className="text-muted-foreground">
              {/* Who sees what is the database's: a tech lead with View sees only items they asked for or were asked to do. */}
              {lead === "manage" ? "Nobody else on the team has anything open." : "With View access you see only the items you asked for or were asked to do."}
            </p>
          )}
        </ListPart>
      )}
    </>
  );
}
