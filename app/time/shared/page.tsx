import { Users } from "lucide-react";
import type { Metadata } from "next";
import { PeriodPicker } from "@/app/(app)/reports/period-picker";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { Person } from "@/components/person";
import { withParams } from "@/lib/addresses";
import { requireMember } from "@/lib/auth";
import { formatWeekday } from "@/lib/dates";
import { formatMinutes, formatSpan, myRanges, parseRange } from "@/lib/time";
import { getClock, getMyToday, getSharedTime } from "@/lib/time-data";
import { TimeHeader } from "../time-header";

export const metadata: Metadata = { title: "Time shared with me" };

export default async function SharedTimePage({ searchParams }: PageProps<"/time/shared">) {
  await requireMember();
  const { today } = await getMyToday();
  const choice = parseRange(await searchParams, myRanges, today);
  const [clock, entries] = await Promise.all([getClock(), getSharedTime(choice)]);
  return (
    <>
      <TimeHeader current="shared" clock={clock} query={withParams("", choice.period === "custom" ? choice : { period: choice.period })} />
      <PeriodPicker key={choice.period} choice={choice} options={myRanges} path="/time/shared" />
      {entries.length === 0 ? (
        <EmptyState icon={Users} text="Nobody has shared time with you in this range" />
      ) : (
        <DataTable
          caption="Time shared with me"
          columns={[{ label: "Person", sort: "asc" }, { label: "When", sort: "desc" }, { label: "Worked on" }, { label: "Time", numeric: true, sort: "desc" }]}
          rows={entries.map((entry) => ({
            key: entry.id,
            values: [entry.person, entry.start, null, entry.minutes],
            cells: [
              <Person key="person" name={entry.person}>
                <span className="font-medium">{entry.person}</span>
              </Person>,
              <span key="when">
                {formatWeekday(entry.start.slice(0, 10))}
                <span className="block text-xs text-muted-foreground">{formatSpan(entry.start, entry.end)}</span>
              </span>,
              <span key="what">
                {entry.project ?? "Not on a project"}
                {entry.note && <span className="block text-xs text-muted-foreground">{entry.note}</span>}
              </span>,
              formatMinutes(entry.minutes),
            ],
          }))}
        />
      )}
    </>
  );
}
