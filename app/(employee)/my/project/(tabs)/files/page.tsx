import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { ProjectFiles } from "@/components/project-files";
import { requireEmployee } from "@/lib/auth";
import { getMyAccount } from "@/lib/my-account";

export const metadata: Metadata = { title: "Files" };

export default async function MyFilesPage() {
  await requireEmployee();
  const account = await getMyAccount();
  return (
    <>
      <PageHeader level={2} title="Files" description="Links to documents for this project." />
      <ProjectFiles projectId={account.project_id} timeZone={account.timezone} canAdd />
    </>
  );
}
