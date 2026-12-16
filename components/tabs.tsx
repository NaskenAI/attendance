import Link from "next/link";

type Tab = { href: string; label: string; current: boolean };

/** Links that switch between views of the same page. */
export function Tabs({ label, tabs }: { label: string; tabs: Tab[] }) {
  return (
    <nav aria-label={label} className="flex flex-wrap gap-2">
      {tabs.map((tab) => (
        <Link
          key={tab.href}
          href={tab.href}
          aria-current={tab.current ? "page" : undefined}
          className="flex min-h-11 items-center rounded-lg border border-line bg-surface px-3 aria-[current=page]:border-accent aria-[current=page]:font-bold aria-[current=page]:underline"
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
