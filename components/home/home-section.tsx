import type { ReactNode } from "react";

/** One part of Home. With nothing in it, it is a single line that says so. */
export function HomeSection({ id, title, empty, action, children }: { id: string; title: string; empty: string | null; action?: ReactNode; children?: ReactNode }) {
  if (empty !== null) {
    return (
      <section id={id} aria-labelledby={`${id}-title`} className="flex flex-wrap items-baseline gap-x-3 scroll-mt-4">
        <h2 id={`${id}-title`} className="text-base font-medium">
          {title}
        </h2>
        <p className="text-muted-foreground">{empty}</p>
      </section>
    );
  }
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="space-y-3 scroll-mt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={`${id}-title`} className="text-base font-medium">
          {title}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}
