import { CalendarCheck } from "lucide-react";
import type { Metadata } from "next";
import { AttendanceBars } from "@/components/attendance-bars";
import { ButtonLink } from "@/components/button-link";
import { EmptyState } from "@/components/empty-state";
import { ExportLinks } from "@/components/export-links";
import { PageHeader } from "@/components/page-header";
import { ReportTable } from "@/components/report-table";
import { peopleCrumbs } from "@/lib/access";
import { requireProjectViewer } from "@/lib/auth";
import { parsePeriod } from "@/lib/periods";
import { getEmployeeReport } from "@/lib/report-data";
import { describePeriod, historyTable } from "@/lib/report-tables";
import { PeriodPicker } from "../../period-picker";

export const metadata: Metadata = { title: "Employee report" };

export default async function EmployeeReportPage({
  params,
  searchParams,
}: PageProps<"/reports/employees/[employeeId]">) {
  await requireProjectViewer();
  const choice = parsePeriod({ period: "all", ...(await searchParams) });
  const { report, employee } = await getEmployeeReport((await params).employeeId, choice);
  const path = `/reports/employees/${employee.id}`;

  return (
    <div className="max-w-3xl space-y-6">
      <PageHeader
        title={employee.archived ? `${employee.full_name} (archived)` : employee.full_name}
        crumbs={report.project ? await peopleCrumbs(report.project) : []}
        description={`Attendance history${employee.employee_id ? ` for employee ID ${employee.employee_id}` : ""}.`}
        actions={<ButtonLink href={`/employees/${employee.id}`}>Employee details</ButtonLink>}
      />
      <PeriodPicker key={choice.period} choice={choice} path={path} />
      <h2 className="text-base font-medium">{describePeriod(choice.period, report)}</h2>
      {employee.expected === 0 ? (
        <EmptyState icon={CalendarCheck} text="No meetings count for this person in this period" />
      ) : (
        <>
          <p>
            {employee.percent}% attendance
            {employee.low && <span className="text-destructive">, below the project&apos;s {employee.threshold}%</span>}
          </p>
          <AttendanceBars employees={[employee]} />
          <section className="space-y-2">
            <h2 className="text-base font-medium">Meeting history</h2>
            <ReportTable
              caption={`Meeting history for ${employee.full_name}`}
              table={historyTable(report)}
              link="/meetings"
            />
            <ExportLinks name="meeting history" report="history" params={{ employee: employee.id, ...choice }} />
          </section>
        </>
      )}
    </div>
  );
}
