import { AppShell } from "@/components/app-shell";
import { AdminMenu } from "@/components/menus";
import { requireAdmin } from "@/lib/auth";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const profile = await requireAdmin();
  return <AppShell menu={<AdminMenu superAdmin={profile.role === "super_admin"} />}>{children}</AppShell>;
}
