import Link from "next/link";
import type { ReactNode } from "react";

/** The single-column layout for pages outside the admin area. */
export function MessagePage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col px-4 py-10">
      <main className="flex-1 space-y-5">
        <p className="font-semibold text-muted">Attendance</p>
        <h1 className="text-2xl font-bold">{title}</h1>
        {children}
      </main>
      <footer className="pt-10 text-sm">
        <Link className="text-accent underline" href="/privacy">
          Privacy
        </Link>
      </footer>
    </div>
  );
}
