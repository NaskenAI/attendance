"use client";

import { cn } from "cn";
import Link from "next/link";
import { useEffect, useRef } from "react";

type Tab = { href: string; label: string; current: boolean };
type Props = {
  label: string;
  tabs: Tab[];
  /** "line" is for the pages of a project or section, "switch" for views within one page. */
  look?: "line" | "switch";
};

const looks = {
  line: {
    list: "gap-4 border-b",
    tab: "min-h-9 border-b-2 border-transparent text-muted-foreground hover:text-foreground aria-[current=page]:border-primary aria-[current=page]:font-medium aria-[current=page]:text-foreground",
  },
  switch: {
    list: "w-fit gap-1 rounded-lg border p-1",
    tab: "min-h-7 rounded-md border border-transparent px-3 text-muted-foreground hover:text-foreground aria-[current=page]:border-border aria-[current=page]:bg-card aria-[current=page]:text-foreground",
  },
};

/** Links that switch between pages or views. They are links, not ARIA tabs, because each has its own address. */
export function Tabs({ label, tabs, look = "line" }: Props) {
  const list = useRef<HTMLElement>(null);
  const current = tabs.find((tab) => tab.current)?.href;
  // A row wider than a phone scrolls sideways, so bring the open one into view.
  useEffect(() => {
    const box = list.current;
    const tab = box?.querySelector<HTMLElement>("[aria-current]");
    if (box && tab) box.scrollLeft = tab.offsetLeft - (box.clientWidth - tab.offsetWidth) / 2;
  }, [current]);
  return (
    <nav ref={list} aria-label={label} className={cn("relative flex max-w-full overflow-x-auto overflow-y-hidden", looks[look].list)}>
      {tabs.map((tab) => (
        <Link
          key={tab.href}
          href={tab.href}
          aria-current={tab.current ? "page" : undefined}
          className={cn(
            "flex shrink-0 items-center whitespace-nowrap focus-visible:-outline-offset-2 pointer-coarse:min-h-11",
            looks[look].tab,
          )}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
