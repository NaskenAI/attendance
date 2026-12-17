import { AppShell } from "@/components/app-shell";
import { NavLink } from "@/components/nav-link";
import { requireAdmin } from "@/lib/auth";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const profile = await requireAdmin();
  return (
    <AppShell
      menu={
        <>
          <NavLink href="/" also="/meetings">
            Meetings
          </NavLink>
          <NavLink href="/reports">Reports</NavLink>
          <NavLink href="/employees">Employees</NavLink>
          <NavLink href="/projects">Projects</NavLink>
          {/* Other admins have only the employee requests there. */}
          <NavLink href={profile.role === "super_admin" ? "/admins" : "/admins/requests"}>Admins</NavLink>
        </>
      }
    >
      {children}
    </AppShell>
  );
}
