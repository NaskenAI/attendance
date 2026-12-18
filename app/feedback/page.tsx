import { MessageSquare } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { requireMember } from "@/lib/auth";
import { getMyFeedback } from "@/lib/feedback-data";
import { FeedbackTable } from "./feedback-table";

export const metadata: Metadata = { title: "My feedback" };

export default async function MyFeedbackPage() {
  await requireMember();
  const requests = await getMyFeedback();
  return (
    <div className="space-y-6">
      <PageHeader
        title="My feedback"
        description="What you sent, newest first, with its status and the last reply."
        actions={
          <Button asChild>
            <Link href="/feedback/new">Send feedback</Link>
          </Button>
        }
      />
      {requests.length > 0 ? (
        <FeedbackTable caption="My feedback" requests={requests} />
      ) : (
        <EmptyState icon={MessageSquare} text="You haven't sent any feedback yet" action={<Link className="link" href="/feedback/new">Send feedback</Link>} />
      )}
    </div>
  );
}
