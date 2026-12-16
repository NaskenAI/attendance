import type { Metadata } from "next";
import { requireAdmin } from "@/lib/auth";
import { timeZoneNames } from "@/lib/timezones";
import { ProjectForm } from "../project-form";

export const metadata: Metadata = { title: "New project" };

export default async function NewProjectPage() {
  await requireAdmin();
  return (
    <>
      <h1 className="text-2xl font-bold">New project</h1>
      <ProjectForm projectId={null} timeZones={timeZoneNames()} />
    </>
  );
}
