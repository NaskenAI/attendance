import { MemberShell } from "@/components/member-shell";
import { requireAdmin } from "@/lib/auth";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const profile = await requireAdmin();
  return <MemberShell profile={profile}>{children}</MemberShell>;
}
