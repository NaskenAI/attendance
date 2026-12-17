import { MemberShell } from "@/components/member-shell";
import { requireMember } from "@/lib/auth";

export default async function TimeLayout({ children }: { children: React.ReactNode }) {
  const profile = await requireMember();
  return <MemberShell profile={profile}>{children}</MemberShell>;
}
