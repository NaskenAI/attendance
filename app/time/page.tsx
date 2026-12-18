import { Clock as ClockIcon } from "lucide-react";
import type { Metadata } from "next";
import { PeriodPicker } from "@/app/(app)/reports/period-picker";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { Figures } from "@/components/figures";
import { PageTip } from "@/components/page-tip";
import { PercentBar } from "@/components/percent-bar";
import { Swatch, TimeChart } from "@/components/time-chart";
import { withParams } from "@/lib/addresses";
import { requireMember } from "@/lib/auth";
import { formatWeekday } from "@/lib/dates";
import {
  breakdown, describeRange, formatClock, formatDifference, formatMinutes, mondayOf, myRanges, mySlices, parseRange, summarise, targetKey, toSeries,
  type MyTime, type RangeChoice,
} from "@/lib/time";
import { getClock, getMyTime, getMyToday, getThisWeek, getTimeSettings } from "@/lib/time-data";
import { TimeHeader } from "./time-header";

export const metadata: Metadata = { title: "My time" };

export default async function MyTimePage({ searchParams }: PageProps<"/time">) {
  await requireMember();
  const { today } = await getMyToday();
  const choice = parseRange(await searchParams, myRanges, today);
  const [clock, time, targets] = await Promise.all([getClock(), getMyTime(choice, today), getTimeSettings()]);
  const query = withParams("", choice.period === "custom" ? choice : { period: choice.period });

  return (
    <>
      <TimeHeader current="summary" clock={clock} query={query} />
      <PageTip id="my-time" />
      <PeriodPicker key={choice.period} choice={choice} options={myRanges} path="/time" />
      {(targets.daily || targets.weekly) && <Progress today={today} {...targets} />}
      <h2 className="text-base font-medium">{describeRange(choice)}</h2>
      <Summary time={time} choice={choice} today={today} targets={targets} query={query} />
    </>
  );
}

async function Progress({ today, daily, weekly }: { today: string; daily: number | null; weekly: number | null }) {
  const days = (await getThisWeek(today)).entries.filter(({ kind }) => kind === "work").flatMap((entry) => entry.days);
  const total = (from: string) => days.filter(({ day }) => day >= from).reduce((sum, { minutes }) => sum + minutes, 0);
  const bars = [
    ...(daily ? [{ label: "Today", done: total(today), target: daily }] : []),
    ...(weekly ? [{ label: "This week", done: total(mondayOf(today)), target: weekly }] : []),
  ];
  return (
    <section aria-label="Targets" className="grid gap-4 rounded-lg border bg-card px-4 py-3 sm:grid-cols-2">
      {bars.map(({ label, done, target }) => (
        <div key={label} className="space-y-2">
          <p className="flex flex-wrap justify-between gap-x-4">
            <span className="text-muted-foreground">{label}</span>
            <span>
              <span className="font-medium">{formatMinutes(done)}</span> of {formatMinutes(target)}
            </span>
          </p>
          <PercentBar percent={Math.min(100, (done / target) * 100)} />
        </div>
      ))}
    </section>
  );
}

type SummaryProps = { time: MyTime; choice: RangeChoice; today: string; targets: { daily: number | null; weekly: number | null }; query: string };

function Summary({ time, choice, today, targets, query }: SummaryProps) {
  const figures = summarise(time, choice, today, targets);
  if (figures.worked === 0 && figures.breaks === 0) {
    return <EmptyState icon={ClockIcon} text="No time in this range. Clock in, or add time you didn't clock." />;
  }
  const series = toSeries(time.things.map((thing) => ({ key: targetKey(thing), name: thing.name })));
  const slices = mySlices(time);
  const parts = breakdown(slices, series, choice);
  const { before, longest, shortest } = figures;
  const day = (item: typeof shortest) => ({ value: item ? formatMinutes(item.minutes) : "None", note: item ? formatWeekday(item.day) : undefined });
  const time12 = (minutes: number | null) => (minutes === null ? "None" : formatClock(minutes));
  return (
    <>
      <Figures
        figures={[
          { label: "Worked", value: formatMinutes(figures.worked), note: `${formatDifference(before.change)} ${before.change === 0 ? "as" : "than"} ${describeRange(before)}` },
          { label: "Breaks", value: formatMinutes(figures.breaks) },
          { label: "Days worked", value: figures.daysWorked },
          { label: "Average per day worked", value: figures.perDay === null ? "None" : formatMinutes(figures.perDay) },
          {
            label: "Average per week",
            value: figures.perWeek === null ? "None" : formatMinutes(figures.perWeek),
            note: figures.weeks === 0 ? "No whole week in this range yet" : `Over ${figures.weeks} whole ${figures.weeks === 1 ? "week" : "weeks"}`,
          },
          { label: "Average start and finish", value: `${time12(figures.start)} – ${time12(figures.finish)}` },
          { label: "Longest day", ...day(longest) },
          { label: "Shortest day", ...day(shortest) },
          ...(figures.overDaily === null
            ? []
            : [{ label: "Against the daily target", value: formatDifference(figures.overDaily, "over", "under"), note: "Over the days you worked" }]),
          ...(figures.overWeekly === null
            ? []
            : [{ label: "Against the weekly target", value: formatDifference(figures.overWeekly, "over", "under"), note: "Over whole weeks" }]),
        ]}
      />
      <TimeChart range={choice} slices={slices} series={series} />
      {parts.length > 0 && (
        <DataTable
          caption="Time by project or label"
          columns={[
            { label: "Project or label", sort: "asc" },
            { label: "Time", numeric: true, sort: "desc" },
            { label: "Share", numeric: true, sort: "desc" },
          ]}
          sorted={1}
          rows={parts.map(({ key, name, colour, minutes, share }) => ({
            key,
            values: [name, minutes, share],
            cells: [
              <span key="name" className="flex items-center gap-2">
                <Swatch colour={colour} />
                <span className="min-w-0 break-words">{name}</span>
              </span>,
              formatMinutes(minutes),
              `${share}%`,
            ],
          }))}
          footer={[["Total", formatMinutes(figures.worked), "100%"]]}
        />
      )}
      <Downloads query={query} />
    </>
  );
}

function Downloads({ query }: { query: string }) {
  return (
    <p className="flex flex-wrap items-center gap-x-4">
      <span className="text-muted-foreground">Download as CSV</span>
      {(["summary", "entries"] as const).map((what) => (
        // A plain link: the router must not try to open a file as a page.
        <a key={what} href={`/time/export${query}${query ? "&" : "?"}what=${what}`} download className="link flex min-h-9 items-center pointer-coarse:min-h-11">
          {what === "summary" ? "Summary" : "Entries"}
        </a>
      ))}
    </p>
  );
}
