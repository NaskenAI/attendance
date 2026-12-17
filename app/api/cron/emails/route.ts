import { createHash, timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
import { isReportEmailReady, sendReportEmails } from "@/lib/report-emails";
import { syncEverything } from "@/lib/sync-reviews";

export const maxDuration = 300;

const hash = (text: string) => createHash("sha256").update(text).digest();

/** Vercel calls this once a day. See vercel.json. */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const given = request.headers.get("authorization") ?? "";
  if (!secret || !timingSafeEqual(hash(given), hash(`Bearer ${secret}`))) {
    return Response.json({ error: "Not allowed" }, { status: 401 });
  }
  // Neither waits for the other, and one that stops does not stop the other.
  const [emails, reviews] = await Promise.allSettled([
    isReportEmailReady() ? sendReportEmails(request.nextUrl.origin) : { status: "Email isn't set up" },
    syncEverything(),
  ]);
  for (const [name, job] of Object.entries({ emails, reviews })) {
    if (job.status === "rejected") console.error(`Daily ${name} stopped:`, job.reason instanceof Error ? job.reason.message : "unknown error");
  }
  if (emails.status === "rejected" || reviews.status === "rejected") {
    return Response.json({ error: "Stopped early. The next run continues." }, { status: 500 });
  }
  return Response.json({ ...emails.value, reviews: reviews.value });
}
