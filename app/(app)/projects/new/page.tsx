import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { requireSuperAdmin } from "@/lib/auth";
import { isReportEmailReady } from "@/lib/report-emails";
import { timeZoneNames } from "@/lib/timezones";
import { ProjectForm } from "../project-form";

export const metadata: Metadata = { title: "New project" };

export default async function NewProjectPage() {
  await requireSuperAdmin();
  return (
    <>
      <PageHeader
        title="New project"
        crumbs={[{ href: "/projects", label: "Projects" }]}
        description="You can change all of this later, in the project's settings."
      />
      <ProjectForm projectId={null} timeZones={timeZoneNames()} emailReady={isReportEmailReady()} />
    </>
  );
}
