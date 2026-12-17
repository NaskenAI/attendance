import { cn } from "cn";
import Link from "next/link";
import { PersonAvatar } from "@/components/person";
import { Table, TableBody, TableCell, TableHead, TableHeader, tablePanelClass, TableRow } from "@/components/ui/table";
import { WeekStatus } from "@/components/week-status";
import { formatWeek } from "@/lib/dates";
import { byName } from "@/lib/employee-sort";
import type { GridProject } from "@/lib/weekly-reports";

/** Employees by weeks, newest week first. It scrolls inside its own box, like the other tables. */
export function ReportGridTable({ project }: { project: GridProject }) {
  const weeks = project.weeks.toReversed();
  const caption = `Weekly reports for ${project.name}`;
  const firstCell = "sticky left-0 z-1 max-w-36 min-w-28 break-words sm:max-w-64";
  return (
    <div role="region" aria-label={caption} tabIndex={0} className={cn(tablePanelClass, "relative max-w-full overflow-x-auto")}>
      <Table className="w-auto min-w-full">
        <caption className="sr-only">{caption}</caption>
        <TableHeader>
          <TableRow className="align-bottom">
            <TableHead className={cn(firstCell, "bg-muted")}>Name</TableHead>
            {weeks.map((week) => (
              <TableHead key={week} className="min-w-36">
                {formatWeek(week)}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody className="divide-y divide-row-line">
          {project.employees.toSorted(byName).map((employee) => (
            <TableRow key={employee.id}>
              <th scope="row" className={cn(firstCell, "bg-card px-4 py-2 font-normal")}>
                <span className="flex items-center gap-2">
                  <PersonAvatar name={employee.full_name} className="max-sm:hidden" />
                  <span className="min-w-0 sm:min-w-32">
                    {employee.full_name}
                    {employee.archived && " (archived)"}
                  </span>
                </span>
              </th>
              {weeks.map((week) => {
                const cell = employee.weeks[week];
                return (
                  <TableCell key={week} className="h-11 py-1 whitespace-nowrap">
                    {cell?.report_id ? (
                      <Link
                        href={`/reports/weekly/${cell.report_id}`}
                        prefetch={false}
                        aria-label={`${employee.full_name}, ${formatWeek(week)}`}
                        className="inline-flex min-h-9 items-center underline decoration-border underline-offset-4 hover:decoration-current pointer-coarse:min-h-11"
                      >
                        <WeekStatus status={cell.status} />
                      </Link>
                    ) : (
                      cell && <WeekStatus status={cell.status} />
                    )}
                  </TableCell>
                );
              })}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
