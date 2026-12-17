import Link from "next/link";
import type { ReactNode } from "react";
import { SignOutButton } from "@/components/sign-out-button";

/** The header, menu and footer around every signed-in page. */
export function AppShell({ menu, children }: { menu: ReactNode; children: ReactNode }) {
  return (
    <>
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex max-w-5xl items-center gap-x-5 px-4 py-1">
          <Link href="/" className="hidden min-h-11 items-center font-bold sm:flex">
            Attendance
          </Link>
          <nav aria-label="Main" className="flex min-w-0 flex-1 flex-wrap gap-x-4">
            {menu}
          </nav>
          {/* On a phone this would push the menu onto a third row. */}
          <div className="hidden sm:block">
            <SignOutButton />
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-5xl space-y-5 px-4 py-6">{children}</main>
      <footer className="mx-auto flex max-w-5xl items-center justify-between px-4 pb-6 text-sm">
        <div className="flex gap-4">
          <Link className="text-accent underline" href="/privacy">
            Privacy
          </Link>
          <Link className="text-accent underline" href="/email-settings">
            Email settings
          </Link>
        </div>
        <div className="sm:hidden">
          <SignOutButton />
        </div>
      </footer>
    </>
  );
}
