import Link from "next/link";
import type { ReactNode } from "react";

export type Crumb = { href: string; label: string };

type Props = {
  title: string;
  /** The pages above this one. The page itself is added at the end. */
  crumbs?: Crumb[];
  description?: ReactNode;
  /** At most one of these is primary. */
  actions?: ReactNode;
};

/** The top of a page: where it is, what it is called, and what can be done there. */
export function PageHeader({ title, crumbs = [], description, actions }: Props) {
  return (
    <header className="space-y-1">
      <nav aria-label="Breadcrumb">
        <ol className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
          {crumbs.map(({ href, label }) => (
            <li key={href} className="flex min-w-0 items-center gap-x-2">
              <Link href={href} className="inline-flex min-h-6 items-center break-words hover:text-foreground hover:underline pointer-coarse:min-h-11">
                {label}
              </Link>
              <span aria-hidden="true">/</span>
            </li>
          ))}
          <li aria-current="page" className="flex min-h-6 min-w-0 items-center break-words">
            {title}
          </li>
        </ol>
      </nav>
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0 space-y-1">
          <h1 className="text-xl font-medium break-words">{title}</h1>
          {description && <div className="max-w-[75ch] break-words text-muted-foreground">{description}</div>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </header>
  );
}
