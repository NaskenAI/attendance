import { NavLink } from "@/components/nav-link";

export function AdminMenu({ superAdmin }: { superAdmin: boolean }) {
  return (
    <>
      <NavLink href="/" also="/meetings">
        Meetings
      </NavLink>
      <NavLink href="/reports">Reports</NavLink>
      <NavLink href="/employees">Employees</NavLink>
      <NavLink href="/projects">Projects</NavLink>
      {/* Other admins have only the employee requests there. */}
      <NavLink href={superAdmin ? "/admins" : "/admins/requests"}>Admins</NavLink>
    </>
  );
}

export function EmployeeMenu() {
  return (
    <>
      <NavLink href="/my/attendance">My attendance</NavLink>
      <NavLink href="/my/reports">My reports</NavLink>
      <NavLink href="/my/files">Files</NavLink>
    </>
  );
}
