import { Coffee } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { EmptyState } from "@/components/empty-state";
import { HowThisPageWorks } from "@/components/how-this-page-works";
import { PageHeader } from "@/components/page-header";
import { PageTip } from "@/components/page-tip";
import { MarkAllRead, Unread } from "@/components/unread";
import { getUnread } from "@/lib/attention-data";
import { requireMember } from "@/lib/auth";
import { formatDateTime, formatDay, zoneName } from "@/lib/dates";
import { describeEntry, type CatchUpEntry } from "@/lib/work";
import { getCatchUp } from "@/lib/work-data";
import { ItemTable } from "../work/work-tables";
import { CaughtUp, RangePicker } from "./controls";

export const metadata: Metadata = { title: "Catch-up" };

const day = z.iso.date().optional().catch(undefined);

/** What happened since the viewer last caught up, or in the days they chose, newest first. */
export default async function CatchUpPage({ searchParams }: PageProps<"/catch-up">) {
  await requireMember();
  const query = await searchParams;
  const from = day.parse(query.from);
  const to = day.parse(query.to);
  const chosen = Boolean(from || to);
  const data = await getCatchUp(from, to);
  const entries = data.days.flatMap(({ entries: list }) => list);
  const [unread, unreadBlockers] = await Promise.all([
    getUnread("work_item", [...data.waiting_on_you, ...data.you_wait_on].map(({ id }) => id).concat(entries.flatMap(({ item_id }) => (item_id ? [item_id] : [])))),
    getUnread("blocker", entries.flatMap(({ blocker_id }) => (blocker_id ? [blocker_id] : []))),
  ]);
  const isUnread = (entry: CatchUpEntry) => (entry.item_id ? unread.has(entry.item_id) : Boolean(entry.blocker_id && unreadBlockers.has(entry.blocker_id)));
  const local = (at: string) => new Date(at).toLocaleTimeString("en-GB", { timeZone: data.zone, hour: "2-digit", minute: "2-digit", hour12: false });
  const since = chosen
    ? "In the days you chose."
    : data.caught_up_at
      ? `Since you last caught up, ${formatDateTime(data.caught_up_at, data.zone)}.`
      : "In the last 7 days.";

  return (
    <div className="space-y-8">
      <PageHeader
        title="Catch-up"
        description={`${since} Times are in ${zoneName(data.zone)}.`}
        actions={!chosen && <CaughtUp />}
      />
      <HowThisPageWorks part="catchUp" />
      <PageTip id="catch-up" />
      <RangePicker from={from} to={to} />
      <section className="space-y-3">
        <h2 className="text-base font-medium">Waiting on you ({data.waiting_on_you.length})</h2>
        {data.waiting_on_you.length > 0 ? (
          <ItemTable caption="Waiting on you" items={data.waiting_on_you} show="creator" unread={unread} />
        ) : (
          <p className="text-muted-foreground">Nobody is waiting on you. When someone asks you for something, it shows here.</p>
        )}
      </section>
      <section className="space-y-3">
        <h2 className="text-base font-medium">You&apos;re waiting on ({data.you_wait_on.length})</h2>
        {data.you_wait_on.length > 0 ? (
          <ItemTable caption="You're waiting on" items={data.you_wait_on} show="assignee" unread={unread} />
        ) : (
          <p className="text-muted-foreground">You aren&apos;t waiting on anyone. Work items you ask others for show here.</p>
        )}
      </section>
      <section className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-medium">What happened</h2>
          <span className="flex flex-wrap gap-2">
            <MarkAllRead kind="work_item" ids={[...new Set(entries.flatMap(({ item_id }) => (item_id && unread.has(item_id) ? [item_id] : [])))]} />
            <MarkAllRead kind="blocker" ids={[...new Set(entries.flatMap(({ blocker_id }) => (blocker_id && unreadBlockers.has(blocker_id) ? [blocker_id] : [])))]} />
          </span>
        </div>
        {data.days.length === 0 && <EmptyState icon={Coffee} text="Nothing new. You're caught up. New, done and overdue work items and blockers show here." />}
        {data.days.map(({ day: date, entries }) => (
          <section key={date} aria-label={formatDay(date)} className="space-y-2">
            <h3 className="font-medium">{formatDay(date)}</h3>
            <ul className="space-y-2">
              {entries.map((entry) => (
                <li key={entry.id} className="flex gap-3">
                  <span className="w-12 shrink-0 text-muted-foreground tabular-nums">{local(entry.at)}</span>
                  <span className="min-w-0 break-words">
                    <Link className="link" href={href(entry)}>
                      <Unread unread={isUnread(entry)}>{describeEntry(entry)}</Unread>
                    </Link>
                    <span className="block text-xs text-muted-foreground">{entry.project}</span>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </section>
    </div>
  );
}

const href = (entry: CatchUpEntry) => (entry.item_id ? `/work/${entry.item_id}` : `/work/blockers/${entry.blocker_id}`);
