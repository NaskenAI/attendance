import type { Metadata } from "next";
import { PeriodPicker } from "@/app/(app)/reports/period-picker";
import { AttendanceBars } from "@/components/attendance-bars";
import { ReportTable } from "@/components/report-table";
import { WeeklyChart } from "@/components/weekly-chart";
import { requireEmployee } from "@/lib/auth";
import { formatDay } from "@/lib/dates";
import { getMyAccount, getMyAttendance } from "@/lib/my-account";
import { parsePeriod } from "@/lib/periods";
import { describePeriod, historyTable, type Table } from "@/lib/report-tables";
import { GitHubSection } from "./github-section";
import { NameForm } from "./name-form";

export const metadata: Metadata = { title: "My attendance" };

/** Keeps "Attended" or "Missed" in view on a phone, where the table scrolls sideways. */
function attendanceSecond(table: Table): Table {
  const move = <T,>([name, date, time, attendance]: T[]) => [name, attendance, date, time];
  return { columns: move(table.columns), rows: table.rows.map(move) };
}

export default async function MyAttendancePage({ searchParams }: PageProps<"/my/attendance">) {
  await requireEmployee();
  const params = await searchParams;
  const choice = parsePeriod({ period: "all", ...params });
  const [account, report] = await Promise.all([getMyAccount(), getMyAttendance(choice)]);
  const [employee] = report.employees;

  return (
    <div className="max-w-3xl space-y-5">
      <div>
        <h1 className="text-2xl font-bold">My attendance</h1>
        <p className="text-muted break-words">{account.project_name}</p>
      </div>
      <PeriodPicker key={choice.period} choice={choice} path="/my/attendance" />
      <h2 className="text-lg font-semibold">{describePeriod(choice.period, report)}</h2>
      {employee.expected === 0 ? (
        <p className="text-muted">
          No meetings count for you in this period. Meetings count from your start date, {formatDay(account.start_date)}.
        </p>
      ) : (
        <>
          <p className="text-lg font-semibold">{employee.percent}% attendance</p>
          <AttendanceBars employees={report.employees} />
          <WeeklyChart weeks={report.weeks} threshold={report.project?.threshold} />
          <section className="space-y-2">
            <h2 className="text-lg font-semibold">Meeting history</h2>
            <ReportTable caption="Your meeting history" table={attendanceSecond(historyTable(report))} />
          </section>
        </>
      )}
      <section className="max-w-xl space-y-3 border-t border-line pt-5">
        <h2 className="text-lg font-semibold">Your details</h2>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 [&_dd]:min-w-0 [&_dd]:break-words [&_dt]:text-muted">
          <dt>Email</dt>
          <dd>{account.email}</dd>
          <dt>Employee ID</dt>
          <dd>{account.employee_id ?? "None"}</dd>
          <dt>Start date</dt>
          <dd>{formatDay(account.start_date)}</dd>
        </dl>
        <p className="text-sm text-muted">If any of these are wrong, ask an admin to change them.</p>
        <NameForm name={account.full_name} />
      </section>
      <GitHubSection result={params.github} />
    </div>
  );
}
