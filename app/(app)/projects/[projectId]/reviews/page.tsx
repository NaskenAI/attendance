import { redirect } from "next/navigation";
import { requireProjectViewer } from "@/lib/auth";
import { keepQuery } from "@/lib/moved";

/** Moved into the project's Reports tab, as Code reviews. */
export default async function MovedReviews({ params, searchParams }: PageProps<"/projects/[projectId]/reviews">) {
  await requireProjectViewer();
  const { projectId } = await params;
  redirect(`/projects/${encodeURIComponent(projectId)}/reports${keepQuery(await searchParams, ["period", "from", "to", "person", "state", "all"], { view: "reviews" })}`);
}
