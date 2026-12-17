import type { Metadata } from "next";
import Link from "next/link";
import { AttendanceBars } from "@/components/attendance-bars";
import { ExportLinks } from "@/components/export-links";
import { ReportTable } from "@/components/report-table";
import { requireAdmin } from "@/lib/auth";
import { parsePeriod } from "@/lib/periods";
import { getEmployeeReport } from "@/lib/report-data";
import { describePeriod, historyTable } from "@/lib/report-tables";
import { PeriodPicker } from "../../period-picker";

export const metadata: Metadata = { title: "Employee report" };

export default async function EmployeeReportPage({
  params,
  searchParams,
}: PageProps<"/reports/employees/[employeeId]">) {
  await requireAdmin();
  const choice = parsePeriod({ period: "all", ...(await searchParams) });
  const { report, employee } = await getEmployeeReport((await params).employeeId, choice);
  const path = `/reports/employees/${employee.id}`;

  return (
    <div className="max-w-3xl space-y-5">
      <div>
        <Link
          href={`/projects/${report.project?.id}/reports`}
          className="inline-flex min-h-11 items-center break-words text-accent underline"
        >
          Reports for {employee.project_name}
        </Link>
        <h1 className="text-2xl font-bold break-words">
          {employee.full_name}
          {employee.archived && " (archived)"}
        </h1>
        {employee.employee_id && <p className="text-muted">Employee ID {employee.employee_id}</p>}
        <Link href={`/employees/${employee.id}`} className="inline-flex min-h-11 items-center text-accent underline">
          Edit employee details
        </Link>
      </div>
      <PeriodPicker key={choice.period} choice={choice} path={path} />
      <h2 className="text-lg font-semibold">{describePeriod(choice.period, report)}</h2>
      {employee.expected === 0 ? (
        <p className="text-muted">No meetings count for this employee in this period.</p>
      ) : (
        <>
          <p className="text-lg font-semibold">
            {employee.percent}% attendance
            {employee.low && <span className="text-danger"> ▼ Low: below {employee.threshold}%</span>}
          </p>
          <AttendanceBars employees={[employee]} />
          <section className="space-y-2">
            <h2 className="text-lg font-semibold">Meeting history</h2>
            <ReportTable
              caption={`Meeting history for ${employee.full_name}`}
              table={historyTable(report)}
              link={(id) => `/meetings/${id}`}
            />
            <ExportLinks name="meeting history" report="history" params={{ employee: employee.id, ...choice }} />
          </section>
        </>
      )}
    </div>
  );
}
