import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { PageHeader } from "@/components/page-header";
import { Status } from "@/components/status";
import { markOpened } from "@/lib/attention-data";
import { requireMember } from "@/lib/auth";
import { formatDateTime, formatDay } from "@/lib/dates";
import { claudePrompt, impacts, kinds, statuses } from "@/lib/feedback";
import { openFeedback, screenshotLink } from "@/lib/feedback-data";
import { getClock } from "@/lib/time-data";
import { ChangeStatus, CopyForClaude, ReplyForm } from "./controls";

export const metadata: Metadata = { title: "Feedback" };

/** One request and its thread. Opening it clears the sender's dot. Everything people wrote is shown as plain text. */
export default async function FeedbackPage({ params }: PageProps<"/feedback/[feedbackId]">) {
  const profile = await requireMember();
  const id = z.uuid().safeParse((await params).feedbackId);
  if (!id.success) notFound();
  const request = await openFeedback(id.data);
  if (!request) notFound();
  await markOpened("feedback", id.data);
  const { timezone } = await getClock();
  const owner = profile.role === "super_admin";
  const shot = request.screenshot ? await screenshotLink(request.screenshot) : null;
  const status = statuses[request.status];
  const prompt = owner ? claudePrompt(request) : null;

  return (
    <div className="max-w-3xl space-y-6">
      <PageHeader
        title={request.title}
        crumbs={[owner && !request.mine ? { href: "/feedback/inbox", label: "Feedback" } : { href: "/feedback", label: "My feedback" }]}
        description={`${kinds[request.kind].label}. ${impacts[request.impact]}.${owner && request.sender ? ` From ${request.sender}.` : ""}`}
        actions={
          (owner || prompt) && (
            <div className="flex flex-wrap gap-2">
              {prompt && <CopyForClaude prompt={prompt} />}
              {request.can_set_status && <ChangeStatus id={request.id} current={request.status} />}
            </div>
          )
        }
      />
      <div className="space-y-1">
        <Status tone={status.tone}>{status.label}</Status>
        {request.status_reason && <p className="break-words whitespace-pre-line">{request.status_reason}</p>}
        {request.fixed_in && request.fixed_on && (
          <p>
            Fixed in{" "}
            <a className="link break-all" href={request.fixed_in} target="_blank" rel="noreferrer">
              {request.fixed_in}
            </a>{" "}
            on {formatDay(request.fixed_on)}
          </p>
        )}
      </div>
      <p className="break-words whitespace-pre-line">{request.details ?? "No details given."}</p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
        <dt className="text-muted-foreground">Sent</dt>
        <dd>{formatDateTime(request.created_at, timezone)}</dd>
        <dt className="text-muted-foreground">Page</dt>
        <dd className="break-all">{request.page ?? "Not known"}</dd>
        <dt className="text-muted-foreground">App version</dt>
        <dd>{request.app_version ?? "Not known"}</dd>
        <dt className="text-muted-foreground">Time zone</dt>
        <dd>{request.time_zone ?? "Not known"}</dd>
        <dt className="text-muted-foreground">Browser</dt>
        <dd>{request.browser ?? "Not known"}</dd>
        <dt className="text-muted-foreground">Screenshot</dt>
        <dd>
          {shot ? (
            <a className="link" href={shot} target="_blank" rel="noreferrer">
              Open screenshot
            </a>
          ) : request.has_screenshot ? (
            "Can't be shown right now"
          ) : (
            "None"
          )}
        </dd>
      </dl>
      {prompt && (
        <details>
          <summary className="cursor-pointer text-muted-foreground">Prompt for Claude Code</summary>
          <pre className="mt-2 rounded-md border bg-card p-3 text-xs break-words whitespace-pre-wrap">{prompt}</pre>
        </details>
      )}
      <section className="space-y-3">
        <h2 className="text-base font-medium">History</h2>
        {request.events.length === 0 && <p className="text-muted-foreground">No replies yet.</p>}
        <ol className="space-y-3">
          {request.events.map((event, index) => (
            <li key={index} className="border-l-2 pl-3">
              <p>
                {event.by}
                {event.kind === "status" ? ` changed the status to ${statuses[event.status ?? "new"].label.toLowerCase()}` : " replied"}
              </p>
              {event.note && <p className="break-words whitespace-pre-line">{event.note}</p>}
              <p className="text-xs text-muted-foreground">{formatDateTime(event.at, timezone)}</p>
            </li>
          ))}
        </ol>
      </section>
      {request.can_reply && <ReplyForm id={request.id} />}
    </div>
  );
}
