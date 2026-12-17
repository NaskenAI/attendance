import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { PeriodPicker } from "@/app/(app)/reports/period-picker";
import { DataTable } from "@/components/data-table";
import { EntryMarks } from "@/components/entry-marks";
import { ExportLinks } from "@/components/export-links";
import { PageHeader } from "@/components/page-header";
import { withParams } from "@/lib/addresses";
import { canManage } from "@/lib/access";
import { requireProjectViewer } from "@/lib/auth";
import { formatWeekday } from "@/lib/dates";
import { describeRange, formatMinutes, formatSpan, parseRange, teamRanges } from "@/lib/time";
import { getMyToday, getProjectEntries, getProjectTime } from "@/lib/time-data";
import { entryName } from "@/lib/time-tables";
import { UnlockEntry } from "./unlock-entry";

export const metadata: Metadata = { title: "Time entries" };

/** One person's entries on the viewer's projects, and the button that unlocks an old one. */
export default async function PersonTimePage({ params, searchParams }: PageProps<"/reports/time/[personId]">) {
  const profile = await requireProjectViewer();
  const personId = z.uuid().safeParse((await params).personId);
  if (!personId.success) notFound();
  const query = await searchParams;
  const { today } = await getMyToday();
  const choice = parseRange(query, teamRanges, today);
  const projectId = z.uuid().safeParse(query.project).data;
  const [entries, { people }] = await Promise.all([getProjectEntries(choice, projectId, personId.data), getProjectTime(choice, projectId)]);
  // Everyone with time on a project the viewer can see, in any range.
  const person = people.find(({ id }) => id === personId.data) ?? notFound();
  const kept = { project: projectId, ...(choice.period === "custom" ? choice : { period: choice.period }) };
  const changeable = new Set<string>();
  for (const id of new Set(entries.map((entry) => entry.project_id))) if (await canManage(id)) changeable.add(id);
  const canUnlock = (entry: (typeof entries)[number]) =>
    entry.locked && changeable.has(entry.project_id) && !(entry.own && profile.role === "employee");

  return (
    <>
      <PageHeader
        title={person.name}
        crumbs={[{ href: "/reports", label: "Reports" }, { href: withParams("/reports/time", kept), label: "Time" }]}
        description={`Time on your projects, ${describeRange(choice)}. Entries lock after 7 days. Unlocking one lets ${person.name} change it for another 7.`}
      />
      <PeriodPicker key={choice.period} choice={choice} options={teamRanges} path={`/reports/time/${person.id}`} keep={projectId ? { project: projectId } : {}} />
      {entries.length === 0 ? (
        <p>No time in this range.</p>
      ) : (
        <>
          <DataTable
            caption={`Time entries of ${person.name}`}
            columns={[
              { label: "When", sort: "desc" },
              { label: "Project", sort: "asc" },
              { label: "Time", numeric: true, sort: "desc" },
              { label: "Actions", hideLabel: true, wide: true },
            ]}
            sorted={0}
            rows={entries.map((entry) => ({
              key: entry.id,
              values: [entry.start, entry.project, entry.minutes, null],
              cells: [
                <span key="when">
                  <span className="font-medium">{formatWeekday(entry.start.slice(0, 10))}</span>
                  <span className="block">{formatSpan(entry.start, entry.end)}</span>
                  <EntryMarks {...entry} />
                </span>,
                <span key="project">
                  {entry.project}
                  {entry.note && <span className="block text-xs text-muted-foreground">{entry.note}</span>}
                </span>,
                formatMinutes(entry.minutes),
                canUnlock(entry) ? <UnlockEntry key="unlock" id={entry.id} name={entryName(entry)} person={person.name} /> : null,
              ],
            }))}
          />
          <ExportLinks name={`time entries of ${person.name}`} report="time-entries" params={{ ...kept, person: person.id }} />
        </>
      )}
    </>
  );
}
