import { DataTable, RowLink } from "@/components/data-table";
import { Person } from "@/components/person";
import { WeekStatus } from "@/components/week-status";
import type { getTeamReports } from "@/lib/team-reports";

type Props = { caption: string; reports: Awaited<ReturnType<typeof getTeamReports>> };

/** One week of the team's submitted reports. */
export function TeamReportTable({ caption, reports }: Props) {
  return (
    <DataTable
      caption={caption}
      columns={[{ label: "Name", sort: "asc" }, { label: "Report" }]}
      rows={reports.map((report) => ({
        key: report.report_id,
        opens: true,
        values: [report.full_name],
        cells: [
          <Person key="name" name={report.full_name}>
            <RowLink href={`/my/reports/team/${report.report_id}`}>{report.full_name}</RowLink>
          </Person>,
          <WeekStatus key="status" status={report.late ? "late" : "submitted"} />,
        ],
      }))}
    />
  );
}
