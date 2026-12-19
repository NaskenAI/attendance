import { getMyToday } from "@/lib/time-data";
import type { Metadata } from "next";
import { CalendarCheck } from "lucide-react";
import Link from "next/link";
import { describeToday } from "@/app/(app)/meetings/today";
import { EmptyState } from "@/components/empty-state";
import { NewestFiles } from "@/components/newest-files";
import { ProjectKnowledge } from "@/components/project-knowledge";
import { Register } from "@/components/register";
import { Status } from "@/components/status";
import { needsAttention, type AttentionItem } from "@/lib/attention";
import { requireProjectViewer } from "@/lib/auth";
import { addDays } from "@/lib/dates";
import { getProjectOverview, getRegister, type ProjectOverview } from "@/lib/project-home";
import { getProject } from "@/lib/projects";
import { getReportGrid } from "@/lib/weekly-report-data";

export const metadata: Metadata = { title: "Project overview" };

export default async function ProjectOverviewPage({ params }: PageProps<"/projects/[projectId]">) {
  await requireProjectViewer();
  const project = await getProject((await params).projectId);
  const [overview, register] = await Promise.all([getProjectOverview(project.id), getRegister(project.id)]);
  const { grid, weeks } = await getLatestReports(overview);
  const path = `/projects/${project.id}`;

  return (
    <div className="space-y-8">
      {!project.archived && (
        <section className="space-y-3">
          <h2 className="text-base font-medium">Today</h2>
          <p className="max-w-[75ch]">{describeToday(overview, (await getMyToday()).timezone)}</p>
        </section>
      )}
      {!project.archived && <NeedsAttention items={needsAttention(register, grid, weeks)} />}
      <section className="space-y-3">
        <h2 className="text-base font-medium">Register</h2>
        {register.meetings.length > 0 ? (
          <Register register={register} caption={`Register for ${project.name}`} link />
        ) : (
          <EmptyState icon={CalendarCheck} text="No meetings have been held yet" />
        )}
      </section>
      <NewestFiles projectId={project.id} timeZone={project.timezone} path={`${path}/files`} canAdd={overview.can_manage} />
      <ProjectKnowledge projectId={project.id} />
    </div>
  );
}

const WEEKS = 4;

/** The last few weeks that should have a report by now. */
async function getLatestReports({ id, reports }: ProjectOverview) {
  if (!reports) return { grid: undefined, weeks: [] };
  const weeks = Array.from({ length: WEEKS }, (_, index) => addDays(reports.week_start, -7 * index));
  const { projects } = await getReportGrid({
    projectId: id,
    period: "custom",
    from: weeks[WEEKS - 1],
    to: addDays(weeks[0], 6),
  });
  return { grid: projects[0], weeks };
}

const SHOWN = 6;

function NeedsAttention({ items }: { items: AttentionItem[] }) {
  const rest = items.slice(SHOWN);
  return (
    <section className="space-y-3">
      <h2 className="text-base font-medium">Needs attention</h2>
      {items.length === 0 ? (
        <p className="text-muted-foreground">Nothing needs attention.</p>
      ) : (
        <div className="divide-y divide-row-line rounded-lg border bg-card">
          <AttentionList items={items.slice(0, SHOWN)} />
          {rest.length > 0 && (
            <details>
              <summary className="flex min-h-11 link cursor-pointer items-center px-4">
                Show {rest.length} more
              </summary>
              <AttentionList items={rest} />
            </details>
          )}
        </div>
      )}
    </section>
  );
}

function AttentionList({ items }: { items: AttentionItem[] }) {
  return (
    <ul className="divide-y divide-row-line">
      {items.map(({ key, name, reason, href, tone }) => (
        <li key={key} className="flex min-h-11 flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2 hover:bg-muted sm:grid sm:grid-cols-[14rem_1fr]">
          <Link href={href} prefetch={false} className="inline-flex min-w-0 items-center font-medium break-words hover:underline pointer-coarse:min-h-11">
            {name}
          </Link>
          <Status tone={tone}>{reason}</Status>
        </li>
      ))}
    </ul>
  );
}
