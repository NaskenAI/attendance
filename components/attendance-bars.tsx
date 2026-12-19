import Link from "next/link";
import { shownName } from "@/lib/person-name";
import type { ReportEmployee } from "@/lib/report";

const SHOWN = 25;

type Props = {
  employees: ReportEmployee[];
  showProject?: boolean;
  link?: boolean;
  /** An employee's own view: missed meetings are grey, not red. */
  quiet?: boolean;
};

/** One bar per employee: meetings attended and missed, with both numbers written out. */
export function AttendanceBars({ employees, showProject, link, quiet }: Props) {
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
                  className="inline-flex items-center hover:underline pointer-coarse:min-h-11"
                >
                  {employee.full_name}
                </Link>
              ) : (
                employee.full_name
              )}
              {shownName({ ...employee, full_name: "" })}
              {showProject && <span className="text-xs text-muted-foreground"> ({employee.project_name})</span>}
            </span>
            <span className="text-muted-foreground">
              {employee.attended} attended, {employee.missed} missed
            </span>
          </div>
          <div aria-hidden="true" className="flex h-1.5 gap-px">
            {employee.attended > 0 && (
              <div className="rounded-full bg-primary" style={{ width: `${(employee.attended / longest) * 100}%` }} />
            )}
            {employee.missed > 0 && (
              <div className={quiet ? "rounded-full bg-muted-foreground/40" : "rounded-full bg-destructive"} style={{ width: `${(employee.missed / longest) * 100}%` }} />
            )}
          </div>
        </li>
      ))}
    </ul>
  );

  return (
    <figure className="space-y-3">
      <figcaption className="text-base font-medium">Meetings attended and missed</figcaption>
      {list(employees.slice(0, SHOWN))}
      {employees.length > SHOWN && (
        <details>
          <summary className="flex min-h-11 link cursor-pointer items-center">
            Show the other {employees.length - SHOWN}
          </summary>
          <div className="pt-2">{list(employees.slice(SHOWN))}</div>
        </details>
      )}
      <p className="text-xs text-muted-foreground">
        Teal is attended, {quiet ? "grey" : "red"} is missed.{employees.length > 1 && " A longer bar means more meetings were expected."}
      </p>
    </figure>
  );
}
