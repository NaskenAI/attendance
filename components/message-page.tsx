import Link from "next/link";
import type { ReactNode } from "react";
import { BrandMark } from "@/components/brand";
import { ThemeChoice } from "@/components/theme-choice";

/** The centred panel for pages outside the app: signing in, and waiting for approval. */
export function MessagePage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col items-center px-4 py-8">
      <main className="my-auto w-full max-w-md space-y-4 rounded-lg border bg-card p-6">
        <BrandMark className="size-8" />
        <h1 className="text-xl font-medium break-words">{title}</h1>
        {children}
      </main>
      <PlainFooter />
    </div>
  );
}

/** For pages without the app's menu. */
export function PlainFooter() {
  return (
    <footer className="flex w-full max-w-md flex-wrap items-center justify-between gap-x-4 pt-6 text-xs">
      <Link className="link inline-flex min-h-9 items-center pointer-coarse:min-h-11" href="/privacy">
        Privacy
      </Link>
      <ThemeChoice />
    </footer>
  );
}
