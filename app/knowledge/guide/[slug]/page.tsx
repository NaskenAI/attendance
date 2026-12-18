import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/page-header";
import { requireMember } from "@/lib/auth";
import { formatDay } from "@/lib/dates";
import { canReadGuide, guideFor, guidePages } from "@/lib/guide";
import { guideUpdated, readGuide } from "@/lib/guide-content";
import { Markdown, markdownHeadings } from "@/lib/markdown";

export const metadata: Metadata = { title: "Using this app" };

/** A page of the built-in guide, read-only, for the viewer's role and below. */
export default async function GuidePage({ params }: PageProps<"/knowledge/guide/[slug]">) {
  const profile = await requireMember();
  const { slug } = await params;
  const viewer = { role: profile.role, lead: Boolean(profile.lead) };
  if (!canReadGuide(slug, viewer)) notFound();
  const page = guidePages.find((one) => one.slug === slug)!;
  const source = (await readGuide(slug)) ?? "";
  // The file's own "# Title" is the page heading.
  const body = source.replace(/^# .*\n/, "");
  const headings = markdownHeadings(body).filter(({ level }) => level === 2);
  const updated = guideUpdated(slug);
  return (
    <div className="max-w-3xl space-y-6">
      <PageHeader
        title={page.title}
        crumbs={[{ href: "/knowledge", label: "Knowledge" }, { href: "/knowledge#using-this-app", label: "Using this app" }]}
        description={updated ? `Last updated ${formatDay(updated)}. This guide changes only with the app.` : "This guide changes only with the app."}
      />
      <nav aria-label="Other guide pages" className="flex flex-wrap gap-x-4 gap-y-1">
        {guideFor(viewer).map((other) =>
          other.slug === slug ? (
            <span key={other.slug} aria-current="page" className="font-medium">
              {other.title}
            </span>
          ) : (
            <Link key={other.slug} className="link inline-flex min-h-9 items-center" href={`/knowledge/guide/${other.slug}`}>
              {other.title}
            </Link>
          ),
        )}
      </nav>
      {headings.length > 2 && (
        <nav aria-label="On this page" className="rounded-md border p-3">
          <p className="pb-1 font-medium">On this page</p>
          <ul className="columns-1 gap-6 sm:columns-2">
            {headings.map(({ id, text }) => (
              <li key={id}>
                <a className="link inline-flex min-h-8 items-center" href={`#${id}`}>
                  {text}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      )}
      <Markdown source={body} sameTab />
    </div>
  );
}
