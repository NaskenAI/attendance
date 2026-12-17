import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/auth";
import { ProjectsOverview } from "./overview";

export const metadata: Metadata = { title: "Archived projects" };

/** Active projects are on the start page, so only the archived ones are here. */
export default async function ProjectsPage({ searchParams }: PageProps<"/projects">) {
  await requireAdmin();
  if ((await searchParams).show !== "archived") redirect("/");
  return <ProjectsOverview archived />;
}
