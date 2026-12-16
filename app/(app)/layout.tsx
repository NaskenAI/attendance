import Link from "next/link";
import { NavLink } from "@/components/nav-link";
import { SignOutButton } from "@/components/sign-out-button";
import { requireAdmin } from "@/lib/auth";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const profile = await requireAdmin();
  return (
    <>
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex max-w-5xl items-center gap-x-5 px-4 py-1">
          <Link href="/" className="hidden min-h-11 items-center font-bold sm:flex">
            Attendance
          </Link>
          <nav aria-label="Main" className="flex min-w-0 flex-1 flex-wrap gap-x-4">
            <NavLink href="/" also="/meetings">
              Meetings
            </NavLink>
            <NavLink href="/reports">Reports</NavLink>
            <NavLink href="/employees">Employees</NavLink>
            <NavLink href="/projects">Projects</NavLink>
            {profile.role === "super_admin" && <NavLink href="/admins">Admins</NavLink>}
          </nav>
          <SignOutButton />
        </div>
      </header>
      <main className="mx-auto max-w-5xl space-y-5 px-4 py-6">{children}</main>
      <footer className="mx-auto max-w-5xl px-4 pb-6 text-sm">
        <Link className="text-accent underline" href="/privacy">
          Privacy
        </Link>
      </footer>
    </>
  );
}
