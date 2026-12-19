import { Clock as ClockIcon } from "lucide-react";
import type { Metadata } from "next";
import { PeriodPicker } from "@/app/(app)/reports/period-picker";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { EntryMarks } from "@/components/entry-marks";
import { withParams } from "@/lib/addresses";
import { requireMember } from "@/lib/auth";
import { formatWeekday } from "@/lib/dates";
import { formatMinutes, formatSpan, myRanges, parseRange, targetKey, type MyEntry } from "@/lib/time";
import { getClock, getMyTime, getMyToday } from "@/lib/time-data";
import { getPeopleToShareWith, getSharing } from "@/lib/sharing-data";
import { levelName } from "@/lib/sharing";
import { getMyAccount } from "@/lib/my-account";
import { entryName } from "@/lib/time-tables";
import { EntryActions } from "../entry-actions";
import { TimeHeader } from "../time-header";

export const metadata: Metadata = { title: "My time entries" };

export default async function EntriesPage({ searchParams }: PageProps<"/time/entries">) {
  const profile = await requireMember();
  const { today } = await getMyToday();
  const choice = parseRange(await searchParams, myRanges, today);
  const [clock, time, settings, people] = await Promise.all([getClock(), getMyTime(choice), getSharing("time"), getPeopleToShareWith()]);
  const names = new Map(time.things.map((thing) => [targetKey(thing), thing.name]));
  const hasTeam = profile.role === "employee";
  const sharing = { people, hasTeam, follows: settings.sharing, time: { project: hasTeam ? (await getMyAccount()).project_name : null } };
  // Nobody else sees time unless its owner shares it, and breaks never.
  const seenBy = (entry: MyEntry) => (entry.kind === "break" ? "Only me" : levelName(entry.sharing ?? settings.sharing, true));
  const total = (entry: MyEntry) => entry.days.reduce((sum, { minutes }) => sum + minutes, 0);

  return (
    <>
      <TimeHeader current="entries" clock={clock} query={withParams("", choice.period === "custom" ? choice : { period: choice.period })} />
      <PeriodPicker key={choice.period} choice={choice} options={myRanges} path="/time/entries" />
      {time.entries.length === 0 ? (
        <EmptyState icon={ClockIcon} text="No time in this range. Clock in, or add time you didn't clock." />
      ) : (
        <>
          <DataTable
            caption="My time entries"
            columns={[
              { label: "When", sort: "desc" },
              { label: "Worked on", sort: "asc" },
              { label: "Time", numeric: true, sort: "desc" },
              { label: "Who can see it" },
              { label: "Actions", hideLabel: true, wide: true },
            ]}
            sorted={0}
            rows={time.entries.toReversed().map((entry) => {
              const name = entry.kind === "break" ? "Break" : (names.get(targetKey(entry)) ?? "Earlier project");
              return {
                key: entry.id,
                values: [entry.start, name, total(entry), null, null],
                cells: [
                  <span key="when">
                    <span className="font-medium">{formatWeekday(entry.start.slice(0, 10))}</span>
                    <span className="block">{formatSpan(entry.start, entry.end)}</span>
                    <EntryMarks {...entry} />
                  </span>,
                  <span key="what">
                    {name}
                    {entry.note && <span className="block text-xs text-muted-foreground">{entry.note}</span>}
                  </span>,
                  formatMinutes(total(entry)),
                  seenBy(entry),
                  entry.end && !(entry.locked && entry.kind === "break") ? (
                    <EntryActions key="actions" entry={entry} name={`${name}, ${entryName(entry)}`} options={clock} sharing={sharing} />
                  ) : null,
                ],
              };
            })}
          />
          <p className="text-xs text-muted-foreground">
            You can change entries for 7 days. After that a manager who can edit the project can unlock its entries. An entry that
            crosses midnight counts here only for the days in the range.
          </p>
        </>
      )}
    </>
  );
}
