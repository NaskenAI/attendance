import { CheckCircle2 } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { PageHeader } from "@/components/page-header";
import { requireMember } from "@/lib/auth";
import { feedbackPage } from "@/lib/feedback";
import { appVersion, getOwnerName } from "@/lib/feedback-data";
import { FeedbackForm } from "./form";

export const metadata: Metadata = { title: "Send feedback" };

export default async function NewFeedbackPage({ searchParams }: PageProps<"/feedback/new">) {
  await requireMember();
  const query = await searchParams;
  const sent = z.uuid().safeParse(query.sent);
  const owner = (await getOwnerName()) || "the owner";
  if (sent.success) {
    return (
      <div className="max-w-xl space-y-4">
        <PageHeader title="Send feedback" crumbs={[{ href: "/feedback", label: "My feedback" }]} />
        <p role="status" className="flex items-center gap-2 text-base font-medium">
          <CheckCircle2 aria-hidden="true" className="size-5 text-primary" />
          Sent to {owner}
        </p>
        <p>
          <Link className="link" href={`/feedback/${sent.data}`}>
            Open your request
          </Link>{" "}
          to see its status and any replies.
        </p>
      </div>
    );
  }
  return (
    <div className="space-y-6">
      <PageHeader
        title="Send feedback"
        crumbs={[{ href: "/feedback", label: "My feedback" }]}
        description={`Tell ${owner} about something broken, or an idea. You'll see what happens to it under My feedback.`}
      />
      <FeedbackForm page={feedbackPage(query.from)} version={appVersion()} />
    </div>
  );
}
