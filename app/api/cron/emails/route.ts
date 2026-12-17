import { createHash, timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
import { isReportEmailReady, sendReportEmails } from "@/lib/report-emails";

export const maxDuration = 300;

const hash = (text: string) => createHash("sha256").update(text).digest();

/** Vercel calls this once a day. See vercel.json. */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const given = request.headers.get("authorization") ?? "";
  if (!secret || !timingSafeEqual(hash(given), hash(`Bearer ${secret}`))) {
    return Response.json({ error: "Not allowed" }, { status: 401 });
  }
  if (!isReportEmailReady()) return Response.json({ status: "Email isn't set up" });
  try {
    return Response.json(await sendReportEmails(request.nextUrl.origin));
  } catch (error) {
    console.error("Report emails stopped:", error instanceof Error ? error.message : "unknown error");
    return Response.json({ error: "Stopped early. The next run continues." }, { status: 500 });
  }
}
