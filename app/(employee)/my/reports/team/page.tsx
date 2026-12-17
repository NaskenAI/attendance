import type { Metadata } from "next";
import Link from "next/link";
import { TeamReportTable } from "@/components/team-report-table";
import { requireEmployee } from "@/lib/auth";
import { formatWeek } from "@/lib/dates";
import { getMyAccount } from "@/lib/my-account";
import { getTeamReports } from "@/lib/team-reports";

export const metadata: Metadata = { title: "Team reports" };

export default async function TeamReportsPage() {
  await requireEmployee();
  const [account, reports] = await Promise.all([getMyAccount(), getTeamReports()]);
  const weeks = Map.groupBy(reports, ({ week_start }) => week_start);

  return (
    <div className="max-w-3xl space-y-5">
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
            <TeamReportTable caption={`Team reports for ${formatWeek(week)}`} reports={items} />
          </section>
        ))
      )}
    </div>
  );
}
