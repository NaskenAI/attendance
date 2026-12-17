import type { Metadata } from "next";
import { ProjectFiles } from "@/components/project-files";
import { requireEmployee } from "@/lib/auth";
import { getMyAccount } from "@/lib/my-account";

export const metadata: Metadata = { title: "Files" };

export default async function MyFilesPage() {
  await requireEmployee();
  const account = await getMyAccount();
  return (
    <div className="max-w-3xl space-y-5">
      <div>
        <h1 className="text-2xl font-bold">Files</h1>
        <p className="text-muted break-words">{account.project_name}</p>
      </div>
      <ProjectFiles projectId={account.project_id} timeZone={account.timezone} />
    </div>
  );
}
