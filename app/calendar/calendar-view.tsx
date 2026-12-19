import { ChevronLeft, ChevronRight } from "lucide-react";
import { IconTip } from "@/components/help-tip";
import { ButtonLink } from "@/components/button-link";
import { Tabs } from "@/components/tabs";
import { withParams } from "@/lib/addresses";
import { requireMember } from "@/lib/auth";
import { calendarRange, calendarViews, describeCalendar, onCalendar, parseCalendar, stepCalendar, TEAM_DAY, type CalendarView } from "@/lib/calendar";
import { zoneName } from "@/lib/dates";
import { getPeopleToShareWith, getSharing } from "@/lib/sharing-data";
import { getClock } from "@/lib/time-data";
import { getCalendarLink, getTimeline } from "@/lib/timeline-data";
import { CalendarBoard } from "./calendar-board";
import { PageHelp } from "@/components/page-help";
import { CalendarHeader } from "./calendar-header";
import { TeamDay } from "./_team/team-day";

type Props = {
  query: Record<string, string | string[] | undefined>;
  /** The page it is on: /calendar, or an employee's project tab. */
  base: string;
  /** 2 inside a page with its own title. */
  level?: 1 | 2;
};

/** Month, week and day, and the team day, with the viewer's events, their projects' meetings and their to-do dates. */
export async function CalendarView({ query, base, level = 1 }: Props) {
  const profile = await requireMember();
  const { timezone, now, projects } = await getClock();
  const today = now.slice(0, 10);
  if (query.view === TEAM_DAY) return <TeamDay query={query} base={base} level={level} />;
  const choice = parseCalendar(query, today);
  const [items, usual, people, linkMade] = await Promise.all([getTimeline(calendarRange(choice)), getSharing("event"), getPeopleToShareWith(), getCalendarLink()]);
  const address = (change: Partial<typeof choice>) => withParams(base, { ...choice, ...change });
  const hasTeam = profile.role === "employee";
  const form = { projects, sharing: { people, hasTeam, canBeBusy: true, follows: usual.sharing, followsBusy: usual.asBusy } };

  return (
    <>
      <CalendarHeader
        help={<PageHelp part="calendar" />}
        level={level}
        // A new event starts on the day being looked at, or today.
        date={choice.view === "day" ? choice.date : today}
        now={now}
        form={form}
        usual={usual}
        linkMade={linkMade}
        timezone={timezone}
        zone={zoneName(timezone)}
      />
      <div className="flex flex-wrap items-center gap-3">
        <Tabs
          label="View"
          look="switch"
          tabs={[
            ...Object.entries(calendarViews).map(([key, label]) => ({ href: address({ view: key as CalendarView }), label, current: key === choice.view })),
            { href: withParams(base, { view: TEAM_DAY, date: choice.date }), label: "Team day", current: false },
          ]}
        />
        <div className="flex items-center gap-1">
          <IconTip text={`Go back one ${choice.view}.`}>
            <ButtonLink variant="ghost" size="icon" href={address({ date: stepCalendar(choice, -1) })} aria-label={`The ${choice.view} before`}>
              <ChevronLeft aria-hidden="true" />
            </ButtonLink>
          </IconTip>
          <ButtonLink variant="outline" href={address({ date: today })}>
            Today
          </ButtonLink>
          <IconTip text={`Go forward one ${choice.view}.`}>
            <ButtonLink variant="ghost" size="icon" href={address({ date: stepCalendar(choice, 1) })} aria-label={`The ${choice.view} after`}>
              <ChevronRight aria-hidden="true" />
            </ButtonLink>
          </IconTip>
        </div>
        <h2 className="text-base font-medium">{describeCalendar(choice)}</h2>
      </div>
      <CalendarBoard key={`${choice.view} ${choice.date}`} choice={choice} now={now} items={onCalendar(items)} form={form} base={base} />
    </>
  );
}
