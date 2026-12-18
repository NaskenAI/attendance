import { ChevronLeft, ChevronRight } from "lucide-react";
import type { Metadata } from "next";
import { IconTip } from "@/components/help-tip";
import { ButtonLink } from "@/components/button-link";
import { PageHeader } from "@/components/page-header";
import { Tabs } from "@/components/tabs";
import { withParams } from "@/lib/addresses";
import { requireMember } from "@/lib/auth";
import { addDays, zoneName } from "@/lib/dates";
import { getClock } from "@/lib/time-data";
import { getTimeline } from "@/lib/timeline-data";
import { describeView, parseTimeline, rangeOf, toLanes, views, type TimelineChoice, type View } from "@/lib/timeline";
import { TimelineView } from "./board";
import { Filters } from "./filters";

export const metadata: Metadata = { title: "Timeline" };

export default async function TimelinePage({ searchParams }: PageProps<"/timeline">) {
  await requireMember();
  const { timezone, now } = await getClock();
  const today = now.slice(0, 10);
  const choice = parseTimeline(await searchParams, today);
  const items = await getTimeline(rangeOf(choice));
  const address = (change: Partial<TimelineChoice>) => withParams("/timeline", { ...choice, ...change });
  const step = choice.view === "day" ? 1 : 7;
  const unique = (pairs: [string | null, string | null][]) =>
    [...new Map(pairs.filter(([id]) => id !== null) as [string, string | null][])]
      .map(([id, name]) => ({ id, name: name ?? "" }))
      .toSorted((a, b) => a.name.localeCompare(b.name));

  return (
    <>
      <PageHeader
        title="Timeline"
        description={`Your day and what others share with you, with the meetings and report due dates of your projects. Times are in ${zoneName(timezone)}.`}
      />
      <div className="flex flex-wrap items-center gap-3">
        <Tabs
          label="View"
          look="switch"
          tabs={Object.entries(views).map(([key, label]) => ({ href: address({ view: key as View }), label, current: key === choice.view }))}
        />
        <div className="flex items-center gap-1">
          <IconTip text={`Go back one ${choice.view}.`}>
            <ButtonLink variant="ghost" size="icon" href={address({ date: addDays(choice.date, -step) })} aria-label={`The ${choice.view} before`}>
              <ChevronLeft aria-hidden="true" />
            </ButtonLink>
          </IconTip>
          <ButtonLink variant="outline" href={address({ date: today })}>
            Today
          </ButtonLink>
          <IconTip text={`Go forward one ${choice.view}.`}>
            <ButtonLink variant="ghost" size="icon" href={address({ date: addDays(choice.date, step) })} aria-label={`The ${choice.view} after`}>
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
      <TimelineView key={`${choice.view} ${choice.date}`} view={choice.view} date={choice.date} now={now} lanes={toLanes(items, choice)} />
    </>
  );
}
