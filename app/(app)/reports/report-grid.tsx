import Link from "next/link";
import { WeekChip } from "@/components/week-chip";
import { formatWeek } from "@/lib/dates";
import { byName } from "@/lib/employee-sort";
import type { GridProject } from "@/lib/weekly-reports";

/** Employees by weeks, newest week first. It scrolls inside its own box, like the other tables. */
export function ReportGridTable({ project }: { project: GridProject }) {
  const weeks = project.weeks.toReversed();
  const caption = `Weekly reports for ${project.name}`;
  const firstCell = "sticky left-0 z-1 max-w-36 min-w-28 bg-surface px-3 py-2 text-left break-words sm:max-w-64";
  return (
    <div
      role="region"
      aria-label={caption}
      tabIndex={0}
      className="relative max-w-full overflow-x-auto rounded-lg border border-line bg-surface"
    >
      <table className="min-w-full border-collapse text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-line align-bottom">
            <th scope="col" className={`font-semibold ${firstCell}`}>
              Employee
            </th>
            {weeks.map((week) => (
              <th key={week} scope="col" className="min-w-32 px-3 py-2 text-left font-semibold">
                {formatWeek(week)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {project.employees.toSorted(byName).map((employee) => (
            <tr key={employee.id}>
              <th scope="row" className={`font-medium ${firstCell}`}>
                {employee.full_name}
                {employee.archived && " (archived)"}
              </th>
              {weeks.map((week) => {
                const cell = employee.weeks[week];
                return (
                  <td key={week} className="px-3 py-1">
                    {cell?.report_id ? (
                      <Link
                        href={`/reports/weekly/${cell.report_id}`}
                        prefetch={false}
                        aria-label={`${employee.full_name}, ${formatWeek(week)}`}
                        className="inline-flex min-h-11 items-center underline"
                      >
                        <WeekChip status={cell.status} />
                      </Link>
                    ) : (
                      cell && <WeekChip status={cell.status} />
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
