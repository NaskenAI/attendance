import { redirect } from "next/navigation";
import { requireProjectViewer } from "@/lib/auth";
import { keepQuery } from "@/lib/moved";

/** Moved into the project's Reports tab. */
export default async function MovedWeeklyReports({ params, searchParams }: PageProps<"/projects/[projectId]/weekly-reports">) {
  await requireProjectViewer();
  const { projectId } = await params;
  redirect(`/projects/${encodeURIComponent(projectId)}/reports${keepQuery(await searchParams, ["period", "from", "to"], { view: "weekly-reports" })}`);
}
