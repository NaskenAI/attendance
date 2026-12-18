import Link from "next/link";
import { Unread } from "@/components/unread";
import { formatDay } from "@/lib/dates";
import type { KnowledgePage } from "@/lib/knowledge";

/** Pages in a section or project, each a link, with who last changed it. */
export function PageList({ pages, unread }: { pages: KnowledgePage[]; unread?: Set<string> }) {
  return (
    <ul className="divide-y rounded-md border">
      {pages.map((page) => (
        <li key={page.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-3 py-2">
          <Link className="link min-h-9 py-2 font-medium" href={`/knowledge/${page.id}`}>
            <Unread unread={Boolean(unread?.has(page.id))}>{page.title}</Unread>
          </Link>
          <span className="text-xs text-muted-foreground">
            {page.archived ? "Archived. " : ""}
            {page.required ? "Required reading. " : ""}Updated {formatDay(page.updated_at.slice(0, 10))}
            {page.updated_by ? ` by ${page.updated_by}` : ""}
          </span>
        </li>
      ))}
    </ul>
  );
}
