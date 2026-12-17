import { Mail } from "lucide-react";
import type { Metadata } from "next";
import { ButtonLink } from "@/components/button-link";
import { DataTable, RowLink } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { Status } from "@/components/status";
import { requireManager } from "@/lib/access";
import { formatDateTime } from "@/lib/dates";
import { getEmailsLeft, listConversations } from "@/lib/email-data";
import { getProject } from "@/lib/projects";
import { isTeamEmailReady, LOG_ADDRESS } from "@/lib/team-email";

export const metadata: Metadata = { title: "Email" };

export default async function ProjectEmailPage({ params }: PageProps<"/projects/[projectId]/email">) {
  const project = await getProject((await params).projectId);
  await requireManager(project.id);
  const ready = isTeamEmailReady();
  const [conversations, left] = await Promise.all([listConversations(project.id), ready ? getEmailsLeft() : 0]);
  const path = `/projects/${project.id}/email`;
  const compose = ready && !project.archived && <ButtonLink href={`${path}/new`}>Email team</ButtonLink>;

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <p className="max-w-[75ch] text-muted-foreground">
          {ready
            ? `Who was emailed and when, not what was said. To add an email you write in Gmail, put ${LOG_ADDRESS} in Bcc. ${left} left to send today.`
            : "Email isn't set up, so nothing can be sent from here."}
        </p>
        {conversations.length > 0 && compose}
      </div>
      {conversations.length === 0 ? (
        <EmptyState icon={Mail} text="No emails yet" action={compose} />
      ) : (
        <DataTable
          caption="Email conversations"
          sorted={2}
          columns={[
            { label: "Subject", sort: "asc" },
            { label: "People", wide: true },
            { label: "Last activity", sort: "desc" },
            { label: "Sent", numeric: true, sort: "desc" },
            { label: "Received", numeric: true, sort: "desc" },
            { label: "Delivery problems", sort: "desc" },
          ]}
          rows={conversations.map((item) => ({
            key: item.id,
            opens: true,
            values: [item.subject, null, item.last_activity_at, item.sent, item.received, item.problems],
            cells: [
              <RowLink key="subject" href={`${path}/${item.id}`}>
                {item.subject}
              </RowLink>,
              item.people.length > 3 ? `${item.people.slice(0, 2).join(", ")} and ${item.people.length - 2} more` : item.people.join(", "),
              formatDateTime(item.last_activity_at, project.timezone),
              item.sent,
              item.received,
              item.problems > 0 ? <Status key="problems" tone="danger">{item.problems}</Status> : "None",
            ],
          }))}
        />
      )}
    </>
  );
}
