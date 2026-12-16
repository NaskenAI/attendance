import Link from "next/link";
import type { ReportEmployee } from "@/lib/report";

const SHOWN = 25;

type Props = { employees: ReportEmployee[]; showProject?: boolean; link?: boolean };

/** One bar per employee: meetings attended and missed, with both numbers written out. */
export function AttendanceBars({ employees, showProject, link }: Props) {
  // Every bar shares one scale, so its length is the number of meetings expected.
  const longest = Math.max(...employees.map(({ expected }) => expected), 1);
  const list = (some: ReportEmployee[]) => (
    <ul className="space-y-3">
      {some.map((employee) => (
        <li key={employee.id} className="space-y-1">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4">
            <span className="min-w-0 break-words">
              {link ? (
                <Link
                  href={`/reports/employees/${employee.id}`}
                  prefetch={false}
                  className="inline-block py-1 text-accent underline"
                >
                  {employee.full_name}
                </Link>
              ) : (
                employee.full_name
              )}
              {employee.archived && " (archived)"}
              {showProject && <span className="text-sm text-muted"> · {employee.project_name}</span>}
            </span>
            <span className="text-sm tabular-nums">
              {employee.attended} attended, {employee.missed} missed
            </span>
          </div>
          <div aria-hidden="true" className="flex h-3 gap-0.5">
            {employee.attended > 0 && (
              <div className="rounded-r bg-attended" style={{ width: `${(employee.attended / longest) * 100}%` }} />
            )}
            {employee.missed > 0 && (
              <div className="rounded-r bg-missed" style={{ width: `${(employee.missed / longest) * 100}%` }} />
            )}
          </div>
        </li>
      ))}
    </ul>
  );

  return (
    <figure className="space-y-3 rounded-lg border border-line bg-surface p-4">
      <figcaption className="font-medium">Meetings attended and missed</figcaption>
      <p aria-hidden="true" className="flex gap-5 text-sm text-muted">
        <span className="flex items-center gap-2">
          <span className="size-3 rounded-sm bg-attended" /> Attended
        </span>
        <span className="flex items-center gap-2">
          <span className="size-3 rounded-sm bg-missed" /> Missed
        </span>
      </p>
      {list(employees.slice(0, SHOWN))}
      {employees.length > SHOWN && (
        <details>
          <summary className="flex min-h-11 cursor-pointer items-center text-accent underline">
            Show the other {employees.length - SHOWN}
          </summary>
          <div className="pt-2">{list(employees.slice(SHOWN))}</div>
        </details>
      )}
    </figure>
  );
}
