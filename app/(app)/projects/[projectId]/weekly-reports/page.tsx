import type { Metadata } from "next";
import { PeriodPicker } from "@/app/(app)/reports/period-picker";
import { WeeklyReports } from "@/app/(app)/reports/views";
import { requireProjectViewer } from "@/lib/auth";
import { parsePeriod } from "@/lib/periods";
import { getProject } from "@/lib/projects";

export const metadata: Metadata = { title: "Weekly reports" };

export default async function ProjectWeeklyReportsPage({
  params,
  searchParams,
}: PageProps<"/projects/[projectId]/weekly-reports">) {
  await requireProjectViewer();
  const project = await getProject((await params).projectId);
  const choice = parsePeriod(await searchParams);
  return (
    <>
      <PeriodPicker key={choice.period} choice={choice} path={`/projects/${project.id}/weekly-reports`} />
      <WeeklyReports choice={choice} project={project} />
    </>
  );
}
