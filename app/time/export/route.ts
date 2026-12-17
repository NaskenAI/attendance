import { notFound } from "next/navigation";
import type { NextRequest } from "next/server";
import { requireMember } from "@/lib/auth";
import { download } from "@/lib/download";
import { describeRange, myRanges, parseRange, summarise } from "@/lib/time";
import { getMyTime, getMyToday, getTimeSettings } from "@/lib/time-data";
import { myEntriesTable, mySummaryTable } from "@/lib/time-tables";

/** The viewer's own time as CSV: every entry, or the summary. */
export async function GET(request: NextRequest) {
  await requireMember();
  const params = Object.fromEntries(request.nextUrl.searchParams);
  const { today } = await getMyToday();
  const range = parseRange(params, myRanges, today);
  if (params.what === "entries") {
    return download(myEntriesTable(await getMyTime(range), range), `My time entries ${describeRange(range)}`, "csv");
  }
  if (params.what !== "summary") notFound();
  const [time, targets] = await Promise.all([getMyTime(range, today), getTimeSettings()]);
  return download(mySummaryTable(time, range, summarise(time, range, today, targets)), `My time summary ${describeRange(range)}`, "csv");
}
