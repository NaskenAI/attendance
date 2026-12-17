import type { Metadata } from "next";
import { ProjectFiles } from "@/components/project-files";
import { requireAdmin } from "@/lib/auth";
import { getProject } from "@/lib/projects";

export const metadata: Metadata = { title: "Files" };

export default async function ProjectFilesPage({
  params,
  searchParams,
}: PageProps<"/projects/[projectId]/files">) {
  await requireAdmin();
  const project = await getProject((await params).projectId);
  return <ProjectFiles projectId={project.id} timeZone={project.timezone} adding={(await searchParams).add === "link"} />;
}
