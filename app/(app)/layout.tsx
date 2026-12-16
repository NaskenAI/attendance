import Link from "next/link";
import { SignOutButton } from "@/components/sign-out-button";
import { requireAdmin } from "@/lib/auth";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const profile = await requireAdmin();
  return (
    <>
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-5 gap-y-1 px-4 py-2">
          <Link href="/" className="flex min-h-11 items-center font-bold">
            Attendance
          </Link>
          <nav aria-label="Main" className="flex flex-1 gap-4">
            <Link href="/students" className="flex min-h-11 items-center text-accent underline">
              Students
            </Link>
            <Link href="/classes" className="flex min-h-11 items-center text-accent underline">
              Classes
            </Link>
            {profile.role === "super_admin" && (
              <Link href="/admins" className="flex min-h-11 items-center text-accent underline">
                Admins
              </Link>
            )}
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
