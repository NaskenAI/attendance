import { MemberShell } from "@/components/member-shell";
import { requireEmployee } from "@/lib/auth";

export default async function EmployeeLayout({ children }: { children: React.ReactNode }) {
  const profile = await requireEmployee();
  return <MemberShell profile={profile}>{children}</MemberShell>;
}
