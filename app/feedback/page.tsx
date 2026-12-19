import { MessageSquare } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { MarkAllRead } from "@/components/unread";
import { getUnread } from "@/lib/attention-data";
import { Button } from "@/components/ui/button";
import { requireMember } from "@/lib/auth";
import { getMyFeedback } from "@/lib/feedback-data";
import { FeedbackTable } from "./feedback-table";

export const metadata: Metadata = { title: "My feedback" };

export default async function MyFeedbackPage() {
  await requireMember();
  const requests = await getMyFeedback();
  const unread = await getUnread("feedback", requests.map(({ id }) => id));
  return (
    <div className="space-y-6">
      <PageHeader help="sendFeedback"
        title="My feedback"
        description="What you sent, newest first, with its status and the last reply."
        actions={
          <Button asChild>
            <Link href="/feedback/new">Send feedback</Link>
          </Button>
        }
      />
      {requests.length > 0 ? (
        <>
          <div className="flex justify-end">
            <MarkAllRead kind="feedback" ids={requests.filter(({ id, unseen }) => unread.has(id) || unseen).map(({ id }) => id)} />
          </div>
          <FeedbackTable caption="My feedback" requests={requests} unread={unread} />
        </>
      ) : (
        <EmptyState icon={MessageSquare} text="You haven't sent any feedback yet. When something breaks or you have an idea, send it and follow it here." action={<Link className="link" href="/feedback/new">Send feedback</Link>} />
      )}
    </div>
  );
}
