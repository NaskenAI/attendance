import { MemberShell } from "@/components/member-shell";
import { requireEmployee } from "@/lib/auth";

export default async function EmployeeLayout({ children }: { children: React.ReactNode }) {
  const { role } = await requireEmployee();
  return <MemberShell role={role}>{children}</MemberShell>;
}
