import { AppShell } from "@/components/app-shell";
import { EmployeeMenu } from "@/components/menus";
import { requireEmployee } from "@/lib/auth";

export default async function EmployeeLayout({ children }: { children: React.ReactNode }) {
  await requireEmployee();
  return <AppShell menu={<EmployeeMenu />}>{children}</AppShell>;
}
