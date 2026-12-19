import { ChevronLeft, ChevronRight } from "lucide-react";
import { ButtonLink } from "@/components/button-link";
import { IconTip } from "@/components/help-tip";
import { PageHeader } from "@/components/page-header";
import { Tabs } from "@/components/tabs";
import { withParams } from "@/lib/addresses";
import { calendarViews, TEAM_DAY } from "@/lib/calendar";
import { addDays, zoneName } from "@/lib/dates";
import { getClock } from "@/lib/time-data";
import { getTimeline } from "@/lib/timeline-data";
import { describeView, parseTimeline, rangeOf, toLanes, type TimelineChoice } from "@/lib/timeline";
import { TimelineView } from "./board";
import { Filters } from "./filters";

/** Everyone's day in lanes: the viewer's, what others share, and their projects' meetings and due dates. Was the Timeline. */
export async function TeamDay({ query }: { query: Record<string, string | string[] | undefined> }) {
  const { timezone, now } = await getClock();
  const today = now.slice(0, 10);
  const choice = parseTimeline({ ...query, view: "day" }, today);
  const items = await getTimeline(rangeOf(choice));
  const address = (change: Partial<TimelineChoice>) => withParams("/calendar", { ...choice, ...change, view: TEAM_DAY });
  const unique = (pairs: [string | null, string | null][]) =>
    [...new Map(pairs.filter(([id]) => id !== null) as [string, string | null][])]
      .map(([id, name]) => ({ id, name: name ?? "" }))
      .toSorted((a, b) => a.name.localeCompare(b.name));
  return (
    <>
      <PageHeader help="calendar" title="Calendar" description={`Everyone's day side by side: what you and others share, with your projects' meetings and due dates. Times are in ${zoneName(timezone)}.`} />
      <div className="flex flex-wrap items-center gap-3">
        <Tabs
          label="View"
          look="switch"
          tabs={[
            ...Object.entries(calendarViews).map(([key, label]) => ({ href: withParams("/calendar", { view: key, date: choice.date }), label, current: false })),
            { href: address({}), label: "Team day", current: true },
          ]}
        />
        <div className="flex items-center gap-1">
          <IconTip text="Go back one day.">
            <ButtonLink variant="ghost" size="icon" href={address({ date: addDays(choice.date, -1) })} aria-label="The day before">
              <ChevronLeft aria-hidden="true" />
            </ButtonLink>
          </IconTip>
          <ButtonLink variant="outline" href={address({ date: today })}>
            Today
          </ButtonLink>
          <IconTip text="Go forward one day.">
            <ButtonLink variant="ghost" size="icon" href={address({ date: addDays(choice.date, 1) })} aria-label="The day after">
              <ChevronRight aria-hidden="true" />
            </ButtonLink>
          </IconTip>
        </div>
        <h2 className="text-base font-medium">{describeView(choice)}</h2>
      </div>
      <Filters
        choice={choice}
        projects={unique(items.map(({ project_id, project }) => [project_id, project]))}
        people={unique(items.map(({ person_id, person }) => [person_id, person]))}
      />
      <TimelineView key={choice.date} view="day" date={choice.date} now={now} lanes={toLanes(items, choice)} />
    </>
  );
}
