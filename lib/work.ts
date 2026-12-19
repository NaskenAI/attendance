import { z } from "zod";
import type { StatusTone } from "@/components/status";
import type { Table } from "@/lib/report-tables";

export type WorkState = "open" | "in_progress" | "done" | "declined" | "cancelled";

/** An item as the database's work_item_json gives it. */
export type WorkItem = {
  id: string;
  project_id: string;
  project: string;
  title: string;
  details: string | null;
  created_by: string;
  creator: string;
  assignee_id: string;
  assignee: string;
  due_on: string;
  state: WorkState;
  decline_reason: string | null;
  blocker_id: string | null;
  created_at: string;
  updated_at: string;
  closed_at: string | null;
  overdue: boolean;
  days_overdue: number | null;
};

export type WorkEvent = {
  at: string;
  kind: "created" | "update" | "state" | "reassigned" | "cancelled" | "escalated" | "returned";
  state: WorkState | null;
  note: string | null;
  actor: string;
  assignee: string | null;
};
export type WorkItemDetails = WorkItem & { can_update: boolean; can_change_state: boolean; can_reassign: boolean; events: WorkEvent[] };

export type Blocker = {
  id: string;
  project_id: string;
  project: string;
  what: string;
  why: string;
  raised_by: string;
  raiser: string;
  unblocker_id: string | null;
  unblocker: string | null;
  blocked_item_id: string | null;
  blocked_item: string | null;
  taken_by: string | null;
  taker: string | null;
  taken_at: string | null;
  resolved_at: string | null;
  resolver: string | null;
  resolution_note: string | null;
  created_at: string;
};
export type BlockerDetails = Blocker & {
  can_take: boolean;
  can_resolve: boolean;
  taken_item_id: string | null;
  events: { at: string; kind: "raised" | "taken" | "released" | "resolved" | "reopened"; note: string | null; actor: string | null }[];
};

export type MyWork = { assigned: WorkItem[]; escalated: WorkItem[]; waiting_on: WorkItem[]; blockers: Blocker[] };
export type ProjectWork = { open: WorkItem[]; blockers: Blocker[]; resolved: Blocker[] };

export type CatchUpEntry = {
  id: string;
  at: string;
  kind: "item_created" | "item_done" | "item_declined" | "item_escalated" | "item_overdue" | "blocker_raised" | "blocker_taken" | "blocker_resolved";
  item_id?: string;
  blocker_id?: string;
  title: string;
  project: string;
  note?: string | null;
  actor?: string | null;
  creator?: string;
  assignee?: string;
  days_overdue?: number | null;
};
export type CatchUp = {
  zone: string;
  from: string;
  to: string;
  caught_up_at: string | null;
  waiting_on_you: WorkItem[];
  you_wait_on: WorkItem[];
  days: { day: string; entries: CatchUpEntry[] }[];
};

export const workStates: Record<WorkState, { label: string; tone: StatusTone }> = {
  open: { label: "Open", tone: "neutral" },
  in_progress: { label: "In progress", tone: "neutral" },
  done: { label: "Done", tone: "good" },
  declined: { label: "Declined", tone: "warn" },
  cancelled: { label: "Cancelled", tone: "neutral" },
};

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

/** The state in words, with how long it has been overdue. */
export function workStatus(item: Pick<WorkItem, "state" | "overdue" | "days_overdue">): { label: string; tone: StatusTone } {
  if (item.overdue) return { label: `Overdue by ${plural(item.days_overdue ?? 0, "day")}`, tone: "danger" };
  return workStates[item.state];
}

/** One line for each entry in Catch-up. */
export function describeEntry(entry: CatchUpEntry) {
  switch (entry.kind) {
    case "item_created":
      return `${entry.creator} asked ${entry.assignee}: ${entry.title}`;
    case "item_done":
      return `${entry.assignee} finished: ${entry.title}`;
    case "item_declined":
      return `${entry.assignee} declined: ${entry.title}`;
    case "item_overdue":
      return `Overdue, with ${entry.assignee}: ${entry.title}`;
    case "item_escalated":
      return `Escalated to managers, ${plural(entry.days_overdue ?? 0, "day")} overdue, with ${entry.assignee}: ${entry.title}`;
    case "blocker_raised":
      return `${entry.actor} raised a blocker: ${entry.title}`;
    case "blocker_taken":
      return `${entry.actor} is on it: ${entry.title}`;
    case "blocker_resolved":
      return `${entry.actor} resolved a blocker: ${entry.title}`;
  }
}

/** What each event says on an item's history. */
export function describeEvent(event: WorkEvent) {
  switch (event.kind) {
    case "created":
      return `${event.actor} asked ${event.assignee}`;
    case "update":
      return `${event.actor} added an update`;
    case "state":
      return `${event.actor} changed it to ${workStates[event.state ?? "open"].label.toLowerCase()}`;
    case "reassigned":
      return `${event.actor} gave it to ${event.assignee}`;
    case "cancelled":
      return `${event.actor} cancelled it`;
    case "escalated":
      return "Escalated to the project's managers and the owner, because it was overdue";
    case "returned":
      return `Given back to ${event.assignee}`;
  }
}

const date = z.iso.date().optional().catch(undefined);
const historySchema = z.object({
  person: z.uuid().optional().catch(undefined),
  state: z.enum(["open", "in_progress", "done", "declined", "cancelled", "overdue"]).optional().catch(undefined),
  from: date,
  to: date,
});
export type WorkFilter = z.infer<typeof historySchema>;
/** Anything invalid in the address is ignored. */
export const parseWorkFilter = (params: Record<string, string | string[] | undefined>): WorkFilter => historySchema.parse(params);

/** The history as a download. Dates only; the page has the details. */
export function workTable(items: WorkItem[]): Table {
  return {
    columns: ["Title", "Asked by", "Assigned to", "State", "Due", "Days overdue", "Created", "Closed", "Declined because"],
    rows: items.map((item) => [
      item.title,
      item.creator,
      item.assignee,
      item.overdue ? "Overdue" : workStates[item.state].label,
      item.due_on,
      item.days_overdue,
      item.created_at.slice(0, 10),
      item.closed_at?.slice(0, 10) ?? null,
      item.decline_reason,
    ]),
  };
}

/**
 * An employee's one place for work is their project's Work tab, in sections. Managers and the Owner keep
 * My work, which gathers work across their projects.
 */
export const employeeWork = {
  waitingOnMe: "/my/project/work#waiting-on-me",
  iAsked: "/my/project/work#i-asked",
  teamOpen: "/my/project/work#team-open",
  history: "/my/project/work#history",
} as const;

/** Where an employee's team's blockers are: every link to a blocker opens there for them. */
export const teamBlockers = "/my/project/work#blockers";

/** Where an employee's old My work addresses go: each tab to its section, and to-dos to their own page. */
export function employeeWorkAddress(query: Record<string, string | string[] | undefined>) {
  if (query.tab === "to-dos") return query.view === "shared" ? "/to-dos/shared" : "/to-dos";
  if (query.tab === "i-asked") return employeeWork.iAsked;
  if (query.tab === "blockers") return teamBlockers;
  return employeeWork.waitingOnMe;
}

/** The section of the employee's Work tab an item is in, for its breadcrumb. */
export function itemSection(item: Pick<WorkItem, "state" | "assignee_id" | "created_by">, me: string) {
  if (item.state !== "open" && item.state !== "in_progress") return employeeWork.history;
  if (item.assignee_id === me) return employeeWork.waitingOnMe;
  if (item.created_by === me) return employeeWork.iAsked;
  return employeeWork.teamOpen;
}

/** Overdue first, then as they were. */
export const overdueFirst = <T extends Pick<WorkItem, "overdue">>(items: T[]) => items.toSorted((a, b) => Number(b.overdue) - Number(a.overdue));

/** Where a link to a blocker goes, for this viewer. */
export const blockerAddress = (id: string, employee: boolean) => (employee ? teamBlockers : `/work/blockers/${id}`);

/** Where an entry of the catch-up feed opens. */
export const catchUpAddress = (entry: { item_id?: string | null; blocker_id?: string | null }, employee: boolean) =>
  entry.item_id ? `/work/${entry.item_id}` : blockerAddress(entry.blocker_id ?? "", employee);
