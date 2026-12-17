import { ChevronLeft, ChevronRight } from "lucide-react";
import type { Metadata } from "next";
import { ButtonLink } from "@/components/button-link";
import { PageHeader } from "@/components/page-header";
import { Tabs } from "@/components/tabs";
import { withParams } from "@/lib/addresses";
import { requireMember } from "@/lib/auth";
import { addDays, zoneName } from "@/lib/dates";
import { createClient } from "@/lib/supabase/server";
import { getClock } from "@/lib/time-data";
import { describeView, parseTimeline, rangeOf, toLanes, views, type Item, type TimelineChoice, type View } from "@/lib/timeline";
import { DayView, WeekView } from "./board";
import { Filters } from "./filters";

export const metadata: Metadata = { title: "Timeline" };

async function getItems(choice: TimelineChoice) {
  const { from, to } = rangeOf(choice);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("timeline", { p_from: from, p_to: to });
  if (error || !data) throw new Error("Could not load the timeline", { cause: error });
  return (data as unknown as { items: Item[] }).items;
}

export default async function TimelinePage({ searchParams }: PageProps<"/timeline">) {
  await requireMember();
  const { timezone, now } = await getClock();
  const today = now.slice(0, 10);
  const choice = parseTimeline(await searchParams, today);
  const items = await getItems(choice);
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
          <ButtonLink variant="ghost" size="icon" href={address({ date: addDays(choice.date, -step) })} aria-label={`The ${choice.view} before`}>
            <ChevronLeft aria-hidden="true" />
          </ButtonLink>
          <ButtonLink variant="outline" href={address({ date: today })}>
            Today
          </ButtonLink>
          <ButtonLink variant="ghost" size="icon" href={address({ date: addDays(choice.date, step) })} aria-label={`The ${choice.view} after`}>
            <ChevronRight aria-hidden="true" />
          </ButtonLink>
        </div>
        <h2 className="text-base font-medium">{describeView(choice)}</h2>
      </div>
      <Filters
        choice={choice}
        projects={unique(items.map(({ project_id, project }) => [project_id, project]))}
        people={unique(items.map(({ person_id, person }) => [person_id, person]))}
      />
      {choice.view === "day" ? (
        <DayView key={choice.date} day={choice.date} now={now} lanes={toLanes(items, choice)} />
      ) : (
        <WeekView key={choice.date} date={choice.date} now={now} lanes={toLanes(items, choice)} />
      )}
    </>
  );
}
