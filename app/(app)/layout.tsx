import { MemberShell } from "@/components/member-shell";
import { requireAdmin } from "@/lib/auth";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const { role } = await requireAdmin();
  return <MemberShell role={role}>{children}</MemberShell>;
}
