import type { Metadata } from "next";
import Link from "next/link";
import { WeekChip } from "@/components/week-chip";
import { requireEmployee } from "@/lib/auth";
import { formatWeek } from "@/lib/dates";
import { getMyAccount } from "@/lib/my-account";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Team reports" };

export default async function TeamReportsPage() {
  await requireEmployee();
  const supabase = await createClient();
  const [account, { data: reports, error }] = await Promise.all([getMyAccount(), supabase.rpc("team_reports")]);
  if (error) throw new Error("Could not load the team's reports", { cause: error });
  const weeks = Map.groupBy(reports, ({ week_start }) => week_start);

  return (
    <div className="max-w-xl space-y-5">
      <div>
        <Link href="/my/reports" className="inline-flex min-h-11 items-center text-accent underline">
          Back to my reports
        </Link>
        <h1 className="text-2xl font-bold">Team reports</h1>
        <p className="break-words text-muted">{account.project_name}</p>
      </div>
      {!account.share_reports ? (
        <p>Your project does not share reports.</p>
      ) : reports.length === 0 ? (
        <p>No one else has submitted a report yet.</p>
      ) : (
        [...weeks].map(([week, items]) => (
          <section key={week} className="space-y-2">
            <h2 className="font-semibold">{formatWeek(week)}</h2>
            <ul className="divide-y divide-line rounded-lg border border-line bg-surface">
              {items.map((report) => (
                <li key={report.report_id} className="flex flex-wrap items-center justify-between gap-x-4 px-4 py-2">
                  <Link
                    href={`/my/reports/team/${report.report_id}`}
                    prefetch={false}
                    className="inline-flex min-h-11 min-w-0 items-center break-words text-accent underline"
                  >
                    {report.full_name}
                  </Link>
                  <WeekChip status={report.late ? "late" : "submitted"} />
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
    </div>
  );
}
