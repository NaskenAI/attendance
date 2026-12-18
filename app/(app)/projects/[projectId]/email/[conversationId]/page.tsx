import type { Metadata } from "next";
import Link from "next/link";
import { EmailRows } from "@/components/email-rows";
import { ToastFromAddress } from "@/components/toast-from-address";
import { ButtonLink } from "@/components/button-link";
import { requireManager } from "@/lib/access";
import { markOpened } from "@/lib/attention-data";
import { getConversation } from "@/lib/email-data";
import { gmailSearch } from "@/lib/email-record";
import { getProject } from "@/lib/projects";

export const metadata: Metadata = { title: "Email conversation" };

export default async function ConversationPage({
  params,
  searchParams,
}: PageProps<"/projects/[projectId]/email/[conversationId]">) {
  const { projectId, conversationId } = await params;
  const project = await getProject(projectId);
  await requireManager(project.id);
  const conversation = await getConversation(project.id, conversationId);
  await markOpened("email_conversation", conversation.id);
  return (
    <>
      {(await searchParams).sent === "1" && <ToastFromAddress message="Email sent" />}
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0 space-y-1">
          <Link href={`/projects/${project.id}/email`} className="link">
            All emails
          </Link>
          <h2 className="text-base font-medium break-words">{conversation.subject}</h2>
          <p className="text-muted-foreground">The text isn&apos;t kept here. Your Gmail has the replies and your answers. Answer from there, and both sides stay on this list.</p>
        </div>
        <ButtonLink href={gmailSearch(conversation.subject)} target="_blank" rel="noreferrer">
          Find in Gmail
        </ButtonLink>
      </div>
      <EmailRows caption="Emails in this conversation" emails={conversation.emails} timeZone={project.timezone} />
    </>
  );
}
