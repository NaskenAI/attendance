import Link from "next/link";
import type { ReactNode } from "react";

export type Crumb = { href: string; label: string };

type Props = {
  title: string;
  /** The pages above this one. The page itself is added at the end. A top-level page has none and shows no trail. */
  crumbs?: Crumb[];
  /** One line, only where the page isn't obvious. */
  description?: ReactNode;
  /** At most one of these is primary. */
  actions?: ReactNode;
  /** The "?" beside the title. */
  help?: ReactNode;
  /** A small word beside the title, such as "View only", perhaps with an icon. */
  label?: ReactNode;
  /** 2 for a tab of a page that has its own title above, such as a project's Reviews tab. */
  level?: 1 | 2;
};

/** The top of a page: where it is, what it is called, and what can be done there. Safe in a client component; PageHeader adds the guide. */
export function PageHeaderView({ title, crumbs = [], description, actions, help, label, level = 1 }: Props) {
  const Heading = level === 1 ? "h1" : "h2";
  return (
    <header className="space-y-1">
      {crumbs.length > 0 && (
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
      )}
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <div className="flex min-w-0 items-center gap-1">
          <Heading className={level === 1 ? "text-xl font-medium break-words" : "text-base font-medium break-words"}>{title}</Heading>
          {label && (
            <span className="ml-1 inline-flex shrink-0 items-center gap-1 rounded-md border px-1.5 py-0.5 text-xs text-muted-foreground">{label}</span>
          )}
          {help}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {description && <div className="max-w-[75ch] break-words text-muted-foreground">{description}</div>}
    </header>
  );
}
