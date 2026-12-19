import { CalendarCheck } from "lucide-react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PeriodPicker } from "@/app/(app)/reports/period-picker";
import { AttendanceBars } from "@/components/attendance-bars";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { ReportTable } from "@/components/report-table";
import { WeeklyChart } from "@/components/weekly-chart";
import { requireEmployee } from "@/lib/auth";
import { formatDay } from "@/lib/dates";
import { getMyAccount, getMyAttendance } from "@/lib/my-account";
import { parsePeriod } from "@/lib/periods";
import { describePeriod, historyTable } from "@/lib/report-tables";
import { GitHubMoved } from "./github-moved";
import { NameForm } from "./name-form";

export const metadata: Metadata = { title: "My attendance" };

export default async function MyAttendancePage({ searchParams }: PageProps<"/my/attendance">) {
  await requireEmployee();
  const params = await searchParams;
  // GitHub moved to the project's Reviews tab: a connection that started here before comes back there.
  if (typeof params.github === "string") redirect(`/my/project/reviews?github=${encodeURIComponent(params.github)}#github`);
  const choice = parsePeriod({ period: "all", ...params });
  const [account, report] = await Promise.all([getMyAccount(), getMyAttendance(choice)]);
  const [employee] = report.employees;

  return (
    <div className="max-w-3xl space-y-6">
      <PageHeader help="myAttendance"
        title="My attendance"
        description={
          report.project
            ? `The meetings in ${report.project.name} that you attended and missed.`
            : "The meetings you attended and missed, in every project you have been on."
        }
      />
      <PeriodPicker key={choice.period} choice={choice} path="/my/attendance" />
      <h2 className="text-base font-medium">{describePeriod(choice.period, report)}</h2>
      {employee.expected === 0 ? (
        <EmptyState
          icon={CalendarCheck}
          text={
            report.project
              ? `No meetings count for you in this period. They count from your start date, ${formatDay(account.start_date)}.`
              : "No meetings count for you in this period"
          }
        />
      ) : (
        <>
          <p>{employee.percent}% attendance</p>
          <AttendanceBars employees={report.employees} quiet />
          <WeeklyChart weeks={report.weeks} />
          <section className="space-y-3">
            <h2 className="text-base font-medium">Meeting history</h2>
            <ReportTable caption="Your meeting history" table={historyTable(report)} quiet />
          </section>
        </>
      )}
      <section className="max-w-xl space-y-3 border-t pt-6">
        <h2 className="text-base font-medium">Your details</h2>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 [&_dd]:min-w-0 [&_dd]:break-words [&_dt]:text-muted-foreground">
          <dt>Email</dt>
          <dd>{account.email}</dd>
          <dt>Employee ID</dt>
          <dd>{account.employee_id ?? "None"}</dd>
          <dt>Start date</dt>
          <dd>{formatDay(account.start_date)}</dd>
        </dl>
        <p className="text-xs text-muted-foreground">If any of these are wrong, ask a manager to change them.</p>
        <NameForm name={account.full_name} />
      </section>
      <GitHubMoved />
    </div>
  );
}
