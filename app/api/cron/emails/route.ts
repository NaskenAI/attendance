import { createHash, timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
import { sendHeldEmails } from "@/lib/inbound-email";
import { finishLeavers } from "@/lib/privileged";
import { isReportEmailReady, sendReportEmails } from "@/lib/report-emails";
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
  if (!leavers || heldFailed || emails.status === "rejected" || reviews.status === "rejected") {
    return Response.json({ error: "Stopped early. The next run continues." }, { status: 500 });
  }
  return Response.json({ ...emails.value, held, reviews: reviews.value, leavers });
}
