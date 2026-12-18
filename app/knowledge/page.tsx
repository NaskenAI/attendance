import { BookOpen } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { EmptyState } from "@/components/empty-state";
import { HowThisPageWorks } from "@/components/how-this-page-works";
import { MarkAllRead } from "@/components/unread";
import { getUnread } from "@/lib/attention-data";
import { PageHeader } from "@/components/page-header";
import { PageTip } from "@/components/page-tip";
import { Button } from "@/components/ui/button";
import { requireMember } from "@/lib/auth";
import { formatDay } from "@/lib/dates";
import { changes } from "@/lib/knowledge";
import { guideFor } from "@/lib/guide";
import { getKnowledgeHome } from "@/lib/knowledge-data";
import { PageList } from "./page-list";
import { KnowledgeSearch } from "./search";

export const metadata: Metadata = { title: "Knowledge" };

/** Rules, best practices and how-tos: what the viewer must read first, then every section and project. */
export default async function KnowledgePage({ searchParams }: PageProps<"/knowledge">) {
  const profile = await requireMember();
  const guide = guideFor({ role: profile.role, lead: Boolean(profile.lead) });
  const search = z.string().trim().max(100).optional().catch(undefined).parse((await searchParams).q) || undefined;
  const home = await getKnowledgeHome(search);
  const sections = home.sections.filter(({ pages, archived }) => pages.length > 0 || (!search && home.manages_sections && !archived));
  const everyPage = [...home.required, ...home.sections.flatMap(({ pages }) => pages), ...home.projects.flatMap(({ pages }) => pages)];
  const unread = await getUnread("knowledge_page", [...new Set(everyPage.map(({ id }) => id))]);
  const updated = [...new Map(everyPage.filter(({ id }) => unread.has(id)).map((page) => [page.id, page])).values()];
  const nothing = sections.every(({ pages }) => pages.length === 0) && home.projects.length === 0;
  return (
    <div className="space-y-8">
      <PageHeader
        title="Knowledge"
        description="The company's rules, best practices and how-tos, and your project's."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline">
              <Link href="/knowledge/drafts">My drafts</Link>
            </Button>
            {home.publishes && (
              <Button asChild variant="outline">
                <Link href="/knowledge/review">To review ({home.to_review})</Link>
              </Button>
            )}
            {home.manages_sections && (
              <Button asChild variant="outline">
                <Link href="/knowledge/sections">Sections</Link>
              </Button>
            )}
            <Button asChild>
              <Link href="/knowledge/new">{home.publishes ? "New page" : "Write a draft"}</Link>
            </Button>
          </div>
        }
      />
      <HowThisPageWorks part="knowledge" />
      <PageTip id="knowledge" />
      <KnowledgeSearch initial={search} />
      {!search && (
        <section id="using-this-app" aria-labelledby="using-this-app-title" className="scroll-mt-4 space-y-3">
          <h2 id="using-this-app-title" className="text-base font-medium">
            Using this app
          </h2>
          <ul className="divide-y rounded-md border">
            {guide.map((page) => (
              <li key={page.slug} className="px-3 py-2">
                <Link className="link inline-flex min-h-9 items-center font-medium" href={`/knowledge/guide/${page.slug}`}>
                  {page.title}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      {!search && updated.length > 0 && (
        <section aria-labelledby="updated" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="updated" className="text-base font-medium">
              Updated since you last read it ({updated.length})
            </h2>
            <MarkAllRead kind="knowledge_page" ids={updated.map(({ id }) => id)} />
          </div>
          <PageList pages={updated} unread={unread} />
        </section>
      )}
      {home.required.length > 0 && (
        <section aria-labelledby="required" className="space-y-3">
          <h2 id="required" className="text-base font-medium">
            Required reading ({home.required.length})
          </h2>
          <p className="text-muted-foreground">Read these and press &ldquo;I have read this&rdquo; at the bottom of each.</p>
          <PageList pages={home.required} unread={unread} />
        </section>
      )}
      {search && <p>Results for &ldquo;{search}&rdquo;.</p>}
      {nothing && (
        <EmptyState
          icon={BookOpen}
          text={search ? "No pages match. Try other words, or fewer of them." : home.manages_sections ? "No sections yet. Add one, such as Rules or How-tos." : "Nothing here yet. When managers publish rules and how-tos, they show here."}
          action={!search && home.manages_sections ? <Link className="link" href="/knowledge/sections">Add a section</Link> : undefined}
        />
      )}
      {sections.map((section) => (
        <section key={section.id} aria-labelledby={`section-${section.id}`} className="space-y-3">
          <h2 id={`section-${section.id}`} className="text-base font-medium">
            {section.title}
            {section.archived ? " (archived)" : ""}
          </h2>
          {section.pages.length > 0 ? <PageList pages={section.pages} unread={unread} /> : <p className="text-muted-foreground">No pages yet. Pages published in this section show here.</p>}
        </section>
      ))}
      {home.projects.map((project) => (
        <section key={project.id} id={`project-${project.id}`} aria-labelledby={`project-${project.id}-title`} className="scroll-mt-4 space-y-3">
          <h2 id={`project-${project.id}-title`} className="text-base font-medium">
            {project.name}
          </h2>
          <PageList pages={project.pages} unread={unread} />
        </section>
      ))}
      {!search && home.recent.length > 0 && (
        <section aria-labelledby="recent" className="space-y-3">
          <h2 id="recent" className="text-base font-medium">
            Recently updated
          </h2>
          <ul className="space-y-2">
            {home.recent.map((change) => (
              <li key={`${change.page_id}-${change.number}`}>
                <Link className="link" href={`/knowledge/${change.page_id}`}>
                  {change.title}
                </Link>
                <span className="text-muted-foreground">
                  {" "}
                  {change.project ? `(${change.project}) ` : ""}
                  {changes[change.change].toLowerCase()} by {change.by ?? "someone who left"}, {formatDay(change.at.slice(0, 10))}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
