import { FilePen } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { MarkAllRead } from "@/components/unread";
import { getUnread } from "@/lib/attention-data";
import { requireMember } from "@/lib/auth";
import { getMyDrafts } from "@/lib/knowledge-data";
import { DraftTable } from "../draft-table";

export const metadata: Metadata = { title: "My drafts" };

export default async function MyDraftsPage() {
  await requireMember();
  const drafts = await getMyDrafts();
  const unread = await getUnread("knowledge_draft", drafts.map(({ id }) => id));
  return (
    <div className="space-y-6">
      <PageHeader title="My drafts" crumbs={[{ href: "/knowledge", label: "Knowledge" }]} description="Your drafts and suggested edits, and what happened to each." />
      {drafts.length > 0 ? (
        <>
          <div className="flex justify-end">
            <MarkAllRead kind="knowledge_draft" ids={drafts.filter(({ id }) => unread.has(id)).map(({ id }) => id)} />
          </div>
          <DraftTable caption="My drafts" drafts={drafts} unread={unread} />
        </>
      ) : (
        <EmptyState icon={FilePen} text="No drafts yet. Write one, or suggest an edit from any page." action={<Link className="link" href="/knowledge/new">Write a draft</Link>} />
      )}
    </div>
  );
}
