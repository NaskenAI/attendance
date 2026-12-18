import { createHash, timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
import { sendHeldEmails } from "@/lib/inbound-email";
import { escalationEmail, morningEmail } from "@/lib/email-content";
import { sendEmail } from "@/lib/email";
import { isGitHubReady } from "@/lib/github";
import { escalateWorkItems, finishLeavers, morningSummaries } from "@/lib/privileged";
import { appUrl, isReportEmailReady, sendReportEmails } from "@/lib/report-emails";
import { syncEverything } from "@/lib/sync-reviews";
import { isTeamEmailReady } from "@/lib/team-email";

export const maxDuration = 300;

const hash = (text: string) => createHash("sha256").update(text).digest();

/** Vercel calls this once a day. See vercel.json. */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const given = request.headers.get("authorization") ?? "";
  if (!secret || !timingSafeEqual(hash(given), hash(`Bearer ${secret}`))) {
    return Response.json({ error: "Not allowed" }, { status: 401 });
  }
  // People whose last day is over come off every list first, so that nothing below is sent to them.
  let leavers: { finished: number; erased: number } | null = null;
  try {
    leavers = await finishLeavers();
  } catch (error) {
    console.error("Daily leavers stopped:", error instanceof Error ? error.message : "unknown error");
  }
  // Overdue work items are escalated once each. With email set up, each manager gets one digest of the new ones.
  let escalated: { items: number; emails: number } | null = null;
  try {
    const email = isReportEmailReady();
    const digests = await escalateWorkItems(email);
    let emails = 0;
    if (email) {
      const day = new Date().toISOString().slice(0, 10);
      for (const digest of digests) {
        const content = escalationEmail(digest.items, { appUrl: appUrl(request.nextUrl.origin) });
        const result = await sendEmail({ to: digest.email, ...content, key: `work-escalation-${digest.profile_id}-${day}` });
        if (result.sent) emails += 1;
      }
    }
    escalated = { items: new Set(digests.flatMap(({ items }) => items.map(({ id }) => id))).size, emails };
  } catch (error) {
    console.error("Daily escalation stopped:", error instanceof Error ? error.message : "unknown error");
  }
  // Morning summaries, for people whose local morning it is. Skipped without a word when email isn't set up.
  let morning = 0;
  if (isReportEmailReady()) {
    try {
      const day = new Date().toISOString().slice(0, 10);
      for (const person of await morningSummaries(isGitHubReady())) {
        const result = await sendEmail({ to: person.email, ...morningEmail(person.todo, { appUrl: appUrl(request.nextUrl.origin) }), key: `morning-${person.profile_id}-${day}` });
        if (result.sent) morning += 1;
      }
    } catch (error) {
      console.error("Morning summaries stopped:", error instanceof Error ? error.message : "unknown error");
    }
  }
  // Yesterday's conversations go before today's digests, which share the limit.
  let held = 0;
  let heldFailed = false;
  if (isTeamEmailReady()) {
    try {
      held = await sendHeldEmails();
    } catch (error) {
      heldFailed = true;
      console.error("Daily held emails stopped:", error instanceof Error ? error.message : "unknown error");
    }
  }
  // Neither waits for the other, and one that stops does not stop the other.
  const [emails, reviews] = await Promise.allSettled([
    isReportEmailReady() ? sendReportEmails(request.nextUrl.origin) : { status: "Email isn't set up" },
    syncEverything(),
  ]);
  for (const [name, job] of Object.entries({ emails, reviews })) {
    if (job.status === "rejected") console.error(`Daily ${name} stopped:`, job.reason instanceof Error ? job.reason.message : "unknown error");
  }
  if (!leavers || !escalated || heldFailed || emails.status === "rejected" || reviews.status === "rejected") {
    return Response.json({ error: "Stopped early. The next run continues." }, { status: 500 });
  }
  return Response.json({ ...emails.value, held, reviews: reviews.value, leavers, escalated, morning });
}
