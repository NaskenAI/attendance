import type { Metadata } from "next";
import { requireProjectViewer } from "@/lib/auth";
import { ProjectsOverview } from "./overview";

export async function generateMetadata({ searchParams }: PageProps<"/projects">): Promise<Metadata> {
  return { title: (await searchParams).show === "archived" ? "Archived projects" : "Projects" };
}

/** Every project the viewer can see, with how each stands today; or the archived ones. */
export default async function ProjectsPage({ searchParams }: PageProps<"/projects">) {
  await requireProjectViewer();
  return <ProjectsOverview archived={(await searchParams).show === "archived"} />;
}
