import { Inbox } from "lucide-react";
import type { Metadata } from "next";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { requireSuperAdmin } from "@/lib/auth";
import { parseInboxFilter } from "@/lib/feedback";
import { getInbox, getSenders } from "@/lib/feedback-data";
import { FeedbackTable } from "../feedback-table";
import { InboxFilters } from "./filters";

export const metadata: Metadata = { title: "Feedback" };

/** Every request from everyone, for the owner only. */
export default async function FeedbackInboxPage({ searchParams }: PageProps<"/feedback/inbox">) {
  await requireSuperAdmin();
  const filter = parseInboxFilter(await searchParams);
  const [requests, senders] = await Promise.all([getInbox(filter), getSenders()]);
  const fresh = requests.filter(({ status }) => status === "new").length;
  const download = new URLSearchParams(Object.entries(filter).filter((entry): entry is [string, string] => Boolean(entry[1])));
  return (
    <div className="space-y-6">
      <PageHeader title="Feedback" description={`Bug reports and ideas from everyone using the app. ${fresh} new in this list.`} />
      <InboxFilters filter={filter} senders={senders} />
      <div className="flex justify-end">
        <a href={`/feedback/inbox/export?${download}`} download className="link flex min-h-9 items-center pointer-coarse:min-h-11">
          Download CSV
        </a>
      </div>
      {requests.length > 0 ? <FeedbackTable caption="Feedback requests" requests={requests} owner /> : <EmptyState icon={Inbox} text="No requests match" />}
    </div>
  );
}
