import { FileText } from "lucide-react";
import type { Metadata } from "next";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { TeamReportTable } from "@/components/team-report-table";
import { MarkAllRead } from "@/components/unread";
import { getUnread } from "@/lib/attention-data";
import { requireEmployee } from "@/lib/auth";
import { formatWeek } from "@/lib/dates";
import { getMyAccount } from "@/lib/my-account";
import { getTeamReports } from "@/lib/team-reports";

export const metadata: Metadata = { title: "Team reports" };

export default async function TeamReportsPage() {
  await requireEmployee();
  const [account, reports] = await Promise.all([getMyAccount(), getTeamReports()]);
  const weeks = Map.groupBy(reports, ({ week_start }) => week_start);
  const unread = await getUnread("weekly_report", reports.map(({ report_id }) => report_id));

  return (
    <div className="max-w-3xl space-y-6">
      <PageHeader
        title="Team reports"
        crumbs={[{ href: "/my/project", label: account.project_name }, { href: "/my/project/reports", label: "Weekly reports" }]}
        description={`What everyone else in ${account.project_name} has submitted.`}
        actions={<MarkAllRead kind="weekly_report" ids={reports.map(({ report_id }) => report_id).filter((id) => unread.has(id))} />}
      />
      {!account.share_reports ? (
        <EmptyState icon={FileText} text="Your project does not share reports. A manager can turn on Share reports with the team in the project's settings." />
      ) : reports.length === 0 ? (
        <EmptyState icon={FileText} text="No one else has submitted a report yet. When teammates submit theirs, they show here." />
      ) : (
        [...weeks].map(([week, items]) => (
          <section key={week} className="space-y-3">
            <h2 className="text-base font-medium">{formatWeek(week)}</h2>
            <TeamReportTable caption={`Team reports for ${formatWeek(week)}`} reports={items} unread={unread} />
          </section>
        ))
      )}
    </div>
  );
}
