import type { NextRequest } from "next/server";
import { requireSuperAdmin } from "@/lib/auth";
import { download } from "@/lib/download";
import { feedbackTable, parseInboxFilter } from "@/lib/feedback";
import { getInbox } from "@/lib/feedback-data";

/** The inbox as it is filtered on the page. The database answers only the owner. */
export async function GET(request: NextRequest) {
  await requireSuperAdmin();
  const requests = await getInbox(parseInboxFilter(Object.fromEntries(request.nextUrl.searchParams)));
  return download(feedbackTable(requests), "Feedback", "csv");
}
