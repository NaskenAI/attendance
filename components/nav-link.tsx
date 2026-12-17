"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

type Props = {
  href: string;
  /** Other addresses that belong to this section. */
  also?: string[];
  children: ReactNode;
};

/** A main menu link that shows when its section is open. */
export function NavLink({ href, also = [], children }: Props) {
  const pathname = usePathname();
  const isWithin = (path: string) => pathname === path || (path !== "/" && pathname.startsWith(`${path}/`));
  const current = [href, ...also].some(isWithin);
  return (
    <Link
      href={href}
      aria-current={current ? "page" : undefined}
      className="flex min-h-11 items-center whitespace-nowrap text-accent underline aria-[current=page]:font-bold aria-[current=page]:text-text aria-[current=page]:decoration-2"
    >
      {children}
    </Link>
  );
}
