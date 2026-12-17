import type { Metadata } from "next";
import Link from "next/link";
import { ButtonLink } from "@/components/button-link";
import { WeekChip } from "@/components/week-chip";
import { requireEmployee } from "@/lib/auth";
import { formatDay, formatWeek } from "@/lib/dates";
import { getMyAccount } from "@/lib/my-account";
import { getMyWeeks } from "@/lib/weekly-report-data";
import { isWritable } from "@/lib/weekly-reports";

export const metadata: Metadata = { title: "My reports" };

export default async function MyReportsPage() {
  await requireEmployee();
  const [weeks, account] = await Promise.all([getMyWeeks(), getMyAccount()]);
  // The newest week is this one, unless reports are off or the list is empty.
  const [thisWeek, lastWeek] = weeks;
  const lastIsOpen = lastWeek && isWritable(lastWeek.status) && lastWeek.status !== "optional";
  const thisIsOpen = thisWeek && isWritable(thisWeek.status);

  return (
    <div className="max-w-xl space-y-5">
      <h1 className="text-2xl font-bold">My reports</h1>
      {account.share_reports && (
        <p>
          Reports you submit can be read by everyone in {account.project_name}.{" "}
          <Link href="/my/reports/team" className="text-accent underline">
            Read the team&apos;s reports
          </Link>
        </p>
      )}
      {weeks.length === 0 ? (
        <p className="text-muted">Your project does not use weekly reports.</p>
      ) : (
        <>
          <div className="flex flex-wrap gap-3">
            {thisIsOpen && (
              <ButtonLink variant={lastIsOpen ? "secondary" : "primary"} href={`/my/reports/${thisWeek.week_start}`}>
                Write this week&apos;s report
              </ButtonLink>
            )}
            {lastIsOpen && (
              <ButtonLink variant="primary" href={`/my/reports/${lastWeek.week_start}`}>
                Write the report for {formatWeek(lastWeek.week_start)}
              </ButtonLink>
            )}
          </div>
          <p className="text-sm text-muted">A week runs from Monday to Sunday. Only you can read a draft.</p>
          <ul className="divide-y divide-line rounded-lg border border-line bg-surface">
            {weeks.map((week) => (
              <li key={week.week_start} className="flex flex-wrap items-center justify-between gap-x-4 px-4 py-2">
                <div>
                  <Link
                    href={`/my/reports/${week.week_start}`}
                    prefetch={false}
                    className="inline-flex min-h-11 items-center text-accent underline"
                  >
                    {formatWeek(week.week_start)}
                  </Link>
                  {isWritable(week.status) && week.status !== "optional" && (
                    <p className="text-sm text-muted">Due by the end of {formatDay(week.due_on)}</p>
                  )}
                </div>
                <WeekChip status={week.status} />
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
