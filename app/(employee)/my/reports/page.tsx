import { FileText } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { ButtonLink } from "@/components/button-link";
import { DataTable, RowLink } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { WeekStatus } from "@/components/week-status";
import { requireEmployee } from "@/lib/auth";
import { formatDay, formatWeek } from "@/lib/dates";
import { getMyAccount } from "@/lib/my-account";
import { getMyWeeks } from "@/lib/weekly-report-data";
import { isWritable } from "@/lib/weekly-reports";

export const metadata: Metadata = { title: "Weekly reports" };

export default async function MyReportsPage() {
  await requireEmployee();
  const [weeks, account] = await Promise.all([getMyWeeks(), getMyAccount()]);
  // The newest week is this one, unless reports are off or the list is empty.
  const [thisWeek, lastWeek] = weeks;
  const lastIsOpen = lastWeek && isWritable(lastWeek.status) && lastWeek.status !== "optional";
  // After a move, each report names the project it was written for.
  const severalProjects = new Set(weeks.map(({ project_name }) => project_name)).size > 1;
  const thisIsOpen = thisWeek && isWritable(thisWeek.status);

  return (
    <div className="max-w-3xl space-y-6">
      <PageHeader help="myReports"
        title="Weekly reports"
        description="A week runs from Monday to Sunday. Only you can read a draft."
        actions={
          <>
            {thisIsOpen && (
              <ButtonLink variant={lastIsOpen ? "outline" : "default"} href={`/my/reports/${thisWeek.week_start}`}>
                Write this week&apos;s report
              </ButtonLink>
            )}
            {lastIsOpen && (
              <ButtonLink variant="default" href={`/my/reports/${lastWeek.week_start}`}>
                Write the report for {formatWeek(lastWeek.week_start)}
              </ButtonLink>
            )}
          </>
        }
      />
      {account.share_reports && (
        <p>
          Reports you submit can be read by everyone in {account.project_name}.{" "}
          <Link href="/my/reports/team" className="link">
            Read the team&apos;s reports
          </Link>
        </p>
      )}
      {weeks.length === 0 ? (
        <EmptyState icon={FileText} text="Your project does not use weekly reports" />
      ) : (
        <DataTable
          caption="Weekly reports"
          sorted={0}
          columns={[
            { label: "Week", sort: "desc" },
            ...(severalProjects ? [{ label: "Project" }] : []),
            { label: "Status" },
            { label: "Due by the end of" },
          ]}
          rows={weeks.map((week) => ({
            key: week.week_start,
            opens: true,
            values: [week.week_start],
            cells: [
              <RowLink key="week" href={`/my/reports/${week.week_start}`}>
                {formatWeek(week.week_start)}
              </RowLink>,
              ...(severalProjects ? [week.project_name] : []),
              <WeekStatus key="status" status={week.status} />,
              isWritable(week.status) && week.status !== "optional" ? formatDay(week.due_on) : null,
            ],
          }))}
        />
      )}
    </div>
  );
}
