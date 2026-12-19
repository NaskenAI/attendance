import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { PageHeader } from "@/components/page-header";
import { Status } from "@/components/status";
import { ToastFromAddress } from "@/components/toast-from-address";
import { markOpened } from "@/lib/attention-data";
import { requireMember } from "@/lib/auth";
import { getClock } from "@/lib/time-data";
import { formatDateTime } from "@/lib/dates";
import { getMyAccount } from "@/lib/my-account";
import { teamBlockers } from "@/lib/work";
import { getBlocker } from "@/lib/work-data";
import { SettleBlocker, TakeBlocker } from "../../forms";

export const metadata: Metadata = { title: "Blocker" };

const said = { raised: "raised it", taken: "is on it", released: "is no longer on it", resolved: "resolved it", reopened: "reopened it" } as const;

export default async function BlockerPage({ params, searchParams }: PageProps<"/work/blockers/[blockerId]">) {
  const profile = await requireMember();
  const { timezone } = await getClock();
  const id = z.uuid().safeParse((await params).blockerId);
  if (!id.success) notFound();
  const blocker = await getBlocker(id.data);
  if (!blocker) notFound();
  await markOpened("blocker", blocker.id);
  const resolved = blocker.resolved_at !== null;
  return (
    <div className="max-w-3xl space-y-6">
      {(await searchParams).added === "1" && <ToastFromAddress message="Blocker raised" />}
      <PageHeader
        title={blocker.what}
        // An employee's team's blockers are on their project's Work tab.
        crumbs={profile.role === "employee" ? [{ href: "/my/project", label: (await getMyAccount()).project_name }, { href: teamBlockers, label: "Work" }] : [{ href: "/work", label: "My work" }]} description={`Raised by ${blocker.raiser} in ${blocker.project}.`} />
      <Status tone={resolved ? "good" : "warn"}>{resolved ? `Resolved by ${blocker.resolver}` : blocker.taker ? `${blocker.taker} is on it` : "Blocked, nobody on it yet"}</Status>
      <p className="break-words whitespace-pre-line">{blocker.why}</p>
      {blocker.unblocker && <p>Who can unblock it: {blocker.unblocker}</p>}
      {blocker.blocked_item && blocker.blocked_item_id && (
        <p>
          Blocks{" "}
          <Link className="link" href={`/work/${blocker.blocked_item_id}`}>
            {blocker.blocked_item}
          </Link>
        </p>
      )}
      {blocker.taken_item_id && blocker.taker && !resolved && (
        <p>
          <Link className="link" href={`/work/${blocker.taken_item_id}`}>
            The work item for it
          </Link>
          . When it is marked done, this blocker resolves.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {blocker.can_take && <TakeBlocker id={blocker.id} />}
        {blocker.can_resolve && <SettleBlocker id={blocker.id} kind={resolved ? "reopen" : "resolve"} />}
      </div>
      <section className="space-y-3">
        <h2 className="text-base font-medium">History</h2>
        <ol className="space-y-3">
          {blocker.events.map((event, index) => (
            <li key={index} className="border-l-2 pl-3">
              <p>
                {event.actor ?? "Someone"} {said[event.kind]}
              </p>
              {event.note && <p className="break-words whitespace-pre-line text-muted-foreground">{event.note}</p>}
              <p className="text-xs text-muted-foreground">{formatDateTime(event.at, timezone)}</p>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
