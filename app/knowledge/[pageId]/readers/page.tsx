import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { DataTable } from "@/components/data-table";
import { PageHeader } from "@/components/page-header";
import { Status } from "@/components/status";
import { requireMember } from "@/lib/auth";
import { formatDateTime } from "@/lib/dates";
import { getKnowledgePage, getReaders } from "@/lib/knowledge-data";
import { getClock } from "@/lib/time-data";

export const metadata: Metadata = { title: "Who has read it" };

/** For people who publish here: who confirmed the current rules of a required page, and who hasn't. */
export default async function ReadersPage({ params }: PageProps<"/knowledge/[pageId]/readers">) {
  await requireMember();
  const id = z.uuid().safeParse((await params).pageId);
  if (!id.success) notFound();
  const page = await getKnowledgePage(id.data);
  if (!page?.can_publish || !page.required) notFound();
  const [readers, { timezone }] = await Promise.all([getReaders(page.id), getClock()]);
  const done = readers.filter(({ confirmed_at }) => confirmed_at).length;
  return (
    <div className="space-y-6">
      <PageHeader
        title={`Who has read it: ${page.title}`}
        crumbs={[{ href: "/knowledge", label: "Knowledge" }, { href: `/knowledge/${page.id}`, label: page.title }]}
        description={`${done} of ${readers.length} confirmed the current rules. After "Changed the rules", everyone confirms again.`}
      />
      <a href={`/knowledge/${page.id}/readers/export`} download className="link flex min-h-9 items-center pointer-coarse:min-h-11">
        Download CSV
      </a>
      <DataTable
        caption="Who has read it"
        sorted={1}
        columns={[{ label: "Name", sort: "asc", wide: true }, { label: "Confirmed", sort: "asc" }, { label: "When", sort: "desc" }]}
        rows={readers.map((person) => ({
          key: person.id,
          values: [person.name, person.confirmed_at ? 1 : 0, person.confirmed_at],
          cells: [
            person.name,
            <Status key="status" tone={person.confirmed_at ? "good" : "warn"}>
              {person.confirmed_at ? "Confirmed" : "Not yet"}
            </Status>,
            person.confirmed_at ? formatDateTime(person.confirmed_at, timezone) : "",
          ],
        }))}
      />
    </div>
  );
}
