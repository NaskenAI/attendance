import { Inbox } from "lucide-react";
import type { Metadata } from "next";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { MarkAllRead } from "@/components/unread";
import { getUnread } from "@/lib/attention-data";
import { requireMember } from "@/lib/auth";
import { getToReview } from "@/lib/knowledge-data";
import { DraftTable } from "../draft-table";

export const metadata: Metadata = { title: "To review" };

/** Drafts and suggestions sent for review where the viewer publishes, oldest first. */
export default async function ToReviewPage() {
  await requireMember();
  const drafts = await getToReview();
  const unread = await getUnread("knowledge_draft", drafts.map(({ id }) => id));
  return (
    <div className="space-y-6">
      <PageHeader title="To review" crumbs={[{ href: "/knowledge", label: "Knowledge" }]} description="Publish, ask for changes, or decline with a reason. The writer sees the outcome." />
      {drafts.length > 0 ? <>
          <div className="flex justify-end">
            <MarkAllRead kind="knowledge_draft" ids={drafts.filter(({ id }) => unread.has(id)).map(({ id }) => id)} />
          </div>
          <DraftTable caption="To review" drafts={drafts} writer unread={unread} />
        </> : <EmptyState icon={Inbox} text="Nothing is waiting for review. Drafts and suggested edits people send show here." />}
    </div>
  );
}
