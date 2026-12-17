import type { ReactNode } from "react";
import { AppShell } from "@/components/app-shell";
import { AdminMenu, EmployeeMenu } from "@/components/menus";
import type { Role } from "@/lib/auth";

/** Every signed-in page, with the menu for the viewer's role. */
export function MemberShell({ role, children }: { role: Role; children: ReactNode }) {
  return (
    <AppShell menu={role === "employee" ? <EmployeeMenu /> : <AdminMenu superAdmin={role === "super_admin"} />}>
      {children}
    </AppShell>
  );
}
