import Link from "next/link";
import { CaughtUp } from "@/components/home/caught-up";
import { HomeSection } from "@/components/home/home-section";
import { MarkAllRead, Unread } from "@/components/unread";
import { getUnread } from "@/lib/attention-data";
import { formatDateTime, formatDay } from "@/lib/dates";
import { getViewer } from "@/lib/auth";
import { catchUpAddress, describeEntry, type CatchUpEntry } from "@/lib/work";
import { getCatchUp } from "@/lib/work-data";

/** What happened to work items and blockers since the viewer last caught up (or in the days asked for), by day. */
export async function SinceYouLastLooked({ from, to }: { from?: string; to?: string }) {
  const chosen = Boolean(from || to);
  const employee = (await getViewer())?.profile?.role === "employee";
  const href = (entry: CatchUpEntry) => catchUpAddress(entry, employee);
  const data = await getCatchUp(from, to);
  const entries = data.days.flatMap(({ entries: list }) => list);
  const [unread, unreadBlockers] = await Promise.all([
    getUnread("work_item", entries.flatMap(({ item_id }) => (item_id ? [item_id] : []))),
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
    <HomeSection
      id="since"
      title="Since you last looked"
      empty={data.days.length === 0 ? "Nothing new on work items or blockers." : null}
      action={
        <span className="flex flex-wrap gap-2">
          <MarkAllRead kind="work_item" ids={[...new Set(entries.flatMap(({ item_id }) => (item_id && unread.has(item_id) ? [item_id] : [])))]} />
          <MarkAllRead kind="blocker" ids={[...new Set(entries.flatMap(({ blocker_id }) => (blocker_id && unreadBlockers.has(blocker_id) ? [blocker_id] : [])))]} />
          {!chosen && <CaughtUp />}
        </span>
      }
    >
      <p className="text-muted-foreground">
        {since}
        {chosen && (
          <>
            {" "}
            <Link className="link" href="/#since">
              Show what&apos;s new instead
            </Link>
          </>
        )}
      </p>
      {data.days.map(({ day, entries: list }) => (
        <section key={day} aria-label={formatDay(day)} className="space-y-2">
          <h3 className="font-medium">{formatDay(day)}</h3>
          <ul className="space-y-2">
            {list.map((entry) => (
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
    </HomeSection>
  );
}
