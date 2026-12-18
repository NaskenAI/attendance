import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { requireAdmin } from "@/lib/auth";
import { getKnowledgeHome } from "@/lib/knowledge-data";
import { SectionForm, SectionRow } from "./forms";

export const metadata: Metadata = { title: "Sections" };

/** The Owner and managers add, rename, order and archive sections. The list starts empty. */
export default async function SectionsPage() {
  await requireAdmin();
  const home = await getKnowledgeHome();
  return (
    <div className="max-w-2xl space-y-6">
      <PageHeader title="Sections" crumbs={[{ href: "/knowledge", label: "Knowledge" }]} description="Knowledge shows sections in this order, such as Rules, Best practices and How-tos." />
      <SectionForm />
      {home.sections.length === 0 ? (
        <p className="text-muted-foreground">No sections yet.</p>
      ) : (
        <ol className="divide-y rounded-md border">
          {home.sections.map((section, index) => (
            <SectionRow key={section.id} section={section} first={index === 0} last={index === home.sections.length - 1} />
          ))}
        </ol>
      )}
    </div>
  );
}
