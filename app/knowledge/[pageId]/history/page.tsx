import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { DataTable } from "@/components/data-table";
import { PageHeader } from "@/components/page-header";
import { requireMember } from "@/lib/auth";
import { formatDateTime } from "@/lib/dates";
import { changes } from "@/lib/knowledge";
import { getHistory, getKnowledgePage, getVersion } from "@/lib/knowledge-data";
import { getClock } from "@/lib/time-data";
import { DiffView } from "../../diff-view";
import { CompareChoice } from "./compare";
import { RestoreVersion } from "./restore";

export const metadata: Metadata = { title: "History" };

/** Every published version: who changed what and when, and any two compared. */
export default async function HistoryPage({ params, searchParams }: PageProps<"/knowledge/[pageId]/history">) {
  await requireMember();
  const id = z.uuid().safeParse((await params).pageId);
  if (!id.success) notFound();
  const [page, history, { timezone }] = await Promise.all([getKnowledgePage(id.data), getHistory(id.data), getClock()]);
  if (!page || !history) notFound();
  const query = await searchParams;
  const number = z.coerce.number().int().min(1).max(page.version);
  const b = number.catch(page.version).parse(query.b);
  const a = number.catch(Math.max(1, b - 1)).parse(query.a);
  const [older, newer] = await Promise.all([getVersion(page.id, a), getVersion(page.id, b)]);
  return (
    <div className="max-w-4xl space-y-6">
      <PageHeader
        title={`History: ${page.title}`}
        crumbs={[{ href: "/knowledge", label: "Knowledge" }, { href: `/knowledge/${page.id}`, label: page.title }]}
        description="Every published version is kept. Restoring one makes it the newest version."
      />
      <DataTable
        caption="Versions"
        columns={[{ label: "Version", sort: "desc" }, { label: "Change" }, { label: "Written by" }, { label: "Published by" }, { label: "When", sort: "desc" }]}
        sorted={0}
        rows={history.map((version) => ({
          key: String(version.number),
          values: [version.number, null, version.author, version.published_by, version.at],
          cells: [
            String(version.number),
            <span key="change">
              {changes[version.change]}
              {version.restored_from ? `, restored from version ${version.restored_from}` : ""}
              {version.from_suggestion ? ", from a suggestion" : ""}
              {version.note && <span className="block text-xs break-words text-muted-foreground">{version.note}</span>}
            </span>,
            version.author ?? "Someone who left",
            version.published_by ?? "Someone who left",
            formatDateTime(version.at, timezone),
          ],
        }))}
      />
      {page.version > 1 && <CompareChoice id={page.id} versions={page.version} a={a} b={b} />}
      {older && newer && (
        <>
          <h2 className="text-base font-medium">
            Version {a} compared with version {b}
          </h2>
          {older.title !== newer.title && (
            <p>
              Title changed from &ldquo;{older.title}&rdquo; to &ldquo;{newer.title}&rdquo;.
            </p>
          )}
          <DiffView before={older.body} after={newer.body} label={`Changes from version ${a} to ${b}`} />
        </>
      )}
      {page.can_publish && page.version > 1 && (
        <section aria-labelledby="restore" className="space-y-3 border-t pt-6">
          <h2 id="restore" className="text-base font-medium">
            Restore version {a}
          </h2>
          <RestoreVersion id={page.id} number={a} />
        </section>
      )}
    </div>
  );
}
