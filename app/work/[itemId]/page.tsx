import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { PageHeader } from "@/components/page-header";
import { Status } from "@/components/status";
import { ToastFromAddress } from "@/components/toast-from-address";
import { markOpened } from "@/lib/attention-data";
import { requireMember } from "@/lib/auth";
import { getMyAccount } from "@/lib/my-account";
import { getClock } from "@/lib/time-data";
import { formatDateTime, formatDay } from "@/lib/dates";
import { describeEvent, itemSection, workStatus, type WorkItemDetails } from "@/lib/work";
import { getAskable, getAssignable, getWorkItem } from "@/lib/work-data";
import { ChangeItem, RaiseBlocker } from "../forms";
import { Reassign } from "./reassign";

export const metadata: Metadata = { title: "Work item" };

export default async function WorkItemPage({ params, searchParams }: PageProps<"/work/[itemId]">) {
  const profile = await requireMember();
  const { timezone } = await getClock();
  const id = z.uuid().safeParse((await params).itemId);
  if (!id.success) notFound();
  const item = await getWorkItem(id.data);
  if (!item) notFound();
  await markOpened("work_item", item.id);
  const query = await searchParams;
  const status = workStatus(item);
  const open = item.state === "open" || item.state === "in_progress";
  const [people, askable] = await Promise.all([item.can_reassign ? getAssignable(item.project_id) : [], getAskable()]);
  const canRaise = askable.some(({ id: project }) => project === item.project_id);

  return (
    <div className="max-w-3xl space-y-6">
      {query.added === "1" && <ToastFromAddress message="Work item sent" />}
      {query.taken === "1" && <ToastFromAddress message="You're on it" />}
      <PageHeader
        title={item.title}
        crumbs={profile.role === "employee" ? await employeeCrumbs(item, profile.id) : [{ href: "/work", label: "My work" }]}
        description={`${item.creator} asked ${item.assignee} in ${item.project}. Due ${formatDay(item.due_on)}.`}
      />
      <Status tone={status.tone}>{status.label}</Status>
      {item.details && <p className="break-words whitespace-pre-line">{item.details}</p>}
      {item.decline_reason && <p className="break-words whitespace-pre-line">Declined because: {item.decline_reason}</p>}
      {item.blocker_id && (
        <p>
          Made to unblock{" "}
          <Link className="link" href={`/work/blockers/${item.blocker_id}`}>
            a blocker
          </Link>
          . Marking it done resolves the blocker.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {item.can_change_state && item.state !== "in_progress" && open && (
          <ChangeItem id={item.id} change={{ kind: "state", state: "in_progress" }} label="Start" title="Start this?" note={{ label: "Note (optional)" }} done="Marked in progress" />
        )}
        {item.can_change_state && open && (
          <ChangeItem id={item.id} change={{ kind: "state", state: "done" }} label="Mark done" title="Mark this done?" note={{ label: "Note (optional)" }} done="Marked done" primary />
        )}
        {item.can_change_state && open && (
          <ChangeItem id={item.id} change={{ kind: "state", state: "declined" }} label="Decline" title="Decline this?" note={{ label: "Reason", hint: "The person who asked sees it." }} done="Declined" />
        )}
        {item.can_change_state && !open && item.state !== "cancelled" && (
          <ChangeItem id={item.id} change={{ kind: "state", state: "open" }} label="Reopen" title="Reopen this?" note={{ label: "Note (optional)" }} done="Reopened" />
        )}
        {item.can_update && (
          <ChangeItem id={item.id} change={{ kind: "update" }} label="Add update" title="Add an update" note={{ label: "Update" }} done="Update added" />
        )}
        {item.can_reassign && <Reassign id={item.id} people={people.filter(({ id: person }) => person !== item.assignee_id)} />}
        {item.can_reassign && (
          <ChangeItem id={item.id} change={{ kind: "cancel" }} label="Cancel item" title="Cancel this work item?" note={{ label: "Note (optional)", hint: "It stays in the history." }} done="Cancelled" />
        )}
        {open && canRaise && <RaiseBlocker projects={askable.filter(({ id: project }) => project === item.project_id)} itemId={item.id} />}
      </div>
      <section className="space-y-3">
        <h2 className="text-base font-medium">History</h2>
        <ol className="space-y-3">
          {item.events.map((event, index) => (
            <li key={index} className="border-l-2 pl-3">
              <p>{describeEvent(event)}</p>
              {event.note && <p className="break-words whitespace-pre-line text-muted-foreground">{event.note}</p>}
              <p className="text-xs text-muted-foreground">{formatDateTime(event.at, timezone)}</p>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}

/** An employee's work is on their project's Work tab: back to the section the item is in. */
async function employeeCrumbs(item: WorkItemDetails, me: string) {
  const { project_id, project_name } = await getMyAccount();
  return [
    { href: "/my/project", label: project_name },
    // An item from a project they have since left is only in the history.
    { href: item.project_id === project_id ? itemSection(item, me) : "/my/project/work", label: "Work" },
  ];
}
