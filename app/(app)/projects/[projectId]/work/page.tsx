import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { isViewOnlyGuest } from "@/lib/access";
import { requireProjectViewer } from "@/lib/auth";
import { getProject } from "@/lib/projects";
import { parseWorkFilter } from "@/lib/work";
import { ProjectWorkBoard } from "./board";

export const metadata: Metadata = { title: "Work" };

/** The project's open and overdue items, its blockers, and the whole history with filters. */
export default async function ProjectWorkPage({ params, searchParams }: PageProps<"/projects/[projectId]/work">) {
  await requireProjectViewer();
  const project = await getProject((await params).projectId);
  // Work is the project's own team's: not for a tech lead viewing it.
  if (await isViewOnlyGuest(project.id)) notFound();
  return <ProjectWorkBoard project={project} filter={parseWorkFilter(await searchParams)} path={`/projects/${project.id}/work`} />;
}
