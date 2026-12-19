import { redirect } from "next/navigation";
import { requireSuperAdmin } from "@/lib/auth";
import { keepQuery } from "@/lib/moved";

/** The audit log is under Settings, Organisation. Filters come along. */
export default async function AuditPage({ searchParams }: PageProps<"/managers/audit">) {
  await requireSuperAdmin();
  redirect(`/settings/audit${keepQuery(await searchParams, ["actor", "action", "from", "to", "before"])}`);
}
