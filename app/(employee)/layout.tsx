import { AppShell } from "@/components/app-shell";
import { NavLink } from "@/components/nav-link";
import { requireEmployee } from "@/lib/auth";

export default async function EmployeeLayout({ children }: { children: React.ReactNode }) {
  await requireEmployee();
  return (
    <AppShell
      menu={
        <>
          <NavLink href="/my/attendance">My attendance</NavLink>
          <NavLink href="/my/reports">My reports</NavLink>
          <NavLink href="/my/files">Files</NavLink>
        </>
      }
    >
      {children}
    </AppShell>
  );
}
