import { MemberShell } from "@/components/member-shell";
import { requireProjectViewer } from "@/lib/auth";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const profile = await requireProjectViewer();
  return <MemberShell profile={profile}>{children}</MemberShell>;
}
