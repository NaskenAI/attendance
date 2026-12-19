import Link from "next/link";
import { addDays, formatDay } from "@/lib/dates";
import { listProjects } from "@/lib/projects";
import { getViewer } from "@/lib/auth";
import { catchUpAddress, describeEntry, type CatchUpEntry } from "@/lib/work";
import { getCatchUp } from "@/lib/work-data";

/**
 * What happened to this project's work items and blockers in the last 7 days, from the same feed as Home.
 * The feed names projects, not ids, so a name two projects share shows nothing rather than mix them up.
 * Nothing at all when there was no activity.
 */
export async function ProjectActivity({ project, today }: { project: { id: string; name: string }; today: string }) {
  const [data, projects, viewer] = await Promise.all([getCatchUp(addDays(today, -6), today), listProjects(), getViewer()]);
  // A tech lead is an employee: their team's blockers are on their project's Work tab.
  const href = (entry: CatchUpEntry) => catchUpAddress(entry, viewer?.profile?.role === "employee");
  if (projects.filter(({ name }) => name === project.name).length !== 1) return null;
  const days = data.days
    .map(({ day, entries }) => ({ day, entries: entries.filter((entry) => entry.project === project.name) }))
    .filter(({ entries }) => entries.length > 0);
  if (days.length === 0) return null;
  const local = (at: string) => new Date(at).toLocaleTimeString("en-GB", { timeZone: data.zone, hour: "2-digit", minute: "2-digit", hour12: false });
  return (
    <section aria-labelledby="activity" className="space-y-3">
      <h2 id="activity" className="text-base font-medium">
        Last 7 days
      </h2>
      {days.map(({ day, entries }) => (
        <section key={day} aria-label={formatDay(day)} className="space-y-2">
          <h3 className="font-medium">{formatDay(day)}</h3>
          <ul className="space-y-2">
            {entries.map((entry) => (
              <li key={entry.id} className="flex gap-3">
                <span className="w-12 shrink-0 text-muted-foreground tabular-nums">{local(entry.at)}</span>
                <Link className="link min-w-0 break-words" href={href(entry)}>
                  {describeEntry(entry)}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </section>
  );
}
