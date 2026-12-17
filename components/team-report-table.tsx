import { DataTable, RowLink } from "@/components/data-table";
import { WeekChip } from "@/components/week-chip";
import type { getTeamReports } from "@/lib/team-reports";

type Props = { caption: string; reports: Awaited<ReturnType<typeof getTeamReports>> };

/** One week of the team's submitted reports. */
export function TeamReportTable({ caption, reports }: Props) {
  return (
    <DataTable
      caption={caption}
      columns={[{ label: "Name" }, { label: "Report" }]}
      rows={reports.map((report) => ({
        key: report.report_id,
        opens: true,
        cells: [
          <RowLink key="name" href={`/my/reports/team/${report.report_id}`}>
            {report.full_name}
          </RowLink>,
          <WeekChip key="status" status={report.late ? "late" : "submitted"} />,
        ],
      }))}
    />
  );
}
