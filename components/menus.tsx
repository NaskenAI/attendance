import { NavLink } from "@/components/nav-link";

export function AdminMenu({ superAdmin }: { superAdmin: boolean }) {
  return (
    <>
      <NavLink href="/" also={["/projects", "/meetings"]}>
        Projects
      </NavLink>
      <NavLink href="/reports">Reports</NavLink>
      <NavLink href="/employees">People</NavLink>
      {/* Other admins have only the employee requests there. */}
      <NavLink href={superAdmin ? "/admins" : "/admins/requests"} also={["/admins"]}>
        Admins
      </NavLink>
    </>
  );
}

export function EmployeeMenu() {
  return (
    <>
      <NavLink href="/" also={["/my/project"]}>
        My project
      </NavLink>
      <NavLink href="/my/attendance">My attendance</NavLink>
      <NavLink href="/my/reports">My reports</NavLink>
    </>
  );
}
