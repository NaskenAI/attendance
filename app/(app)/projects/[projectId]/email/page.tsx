import { Mail } from "lucide-react";
import type { Metadata } from "next";
import { ButtonLink } from "@/components/button-link";
import { DataTable, RowLink } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { Status } from "@/components/status";
import { Tabs } from "@/components/tabs";
import { MarkAllRead, Unread } from "@/components/unread";
import { requireManager } from "@/lib/access";
import { getUnread } from "@/lib/attention-data";
import { formatDateTime } from "@/lib/dates";
import { getEmailsLeft, listAppEmails, listConversations } from "@/lib/email-data";
import { appEmailKinds, deliveryLabels, type AppEmail, type Conversation } from "@/lib/email-record";
import { getProject } from "@/lib/projects";
import { isTeamEmailReady, LOG_ADDRESS } from "@/lib/team-email";

export const metadata: Metadata = { title: "Email" };

export default async function ProjectEmailPage({ params, searchParams }: PageProps<"/projects/[projectId]/email">) {
  const project = await getProject((await params).projectId);
  await requireManager(project.id);
  const byApp = (await searchParams).show === "app";
  const ready = isTeamEmailReady();
  const path = `/projects/${project.id}/email`;
  const compose = ready && !project.archived && <ButtonLink href={`${path}/new`}>Email team</ButtonLink>;
  const left = ready ? await getEmailsLeft() : 0;
  const views = (
    <Tabs
      label="Emails to show"
      look="switch"
      tabs={[
        { href: path, label: "Conversations", current: !byApp },
        { href: `${path}?show=app`, label: "Sent by the app", current: byApp },
      ]}
    />
  );
  if (byApp) {
    return (
      <>
        {views}
        <p className="max-w-[75ch] text-muted-foreground">
          Emails the app sends by itself for this project, newest first. An access request is here once the person asks to join this project.
        </p>
        <AppEmails emails={await listAppEmails(project.id)} timeZone={project.timezone} />
      </>
    );
  }
  const conversations = await listConversations(project.id);
  const unread = await getUnread("email_conversation", conversations.map(({ id }) => id));
  return (
    <>
      {views}
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <p className="max-w-[75ch] text-muted-foreground">
          {ready
            ? `Who was emailed and when, not what was said. Answer replies from Gmail as usual, and they are recorded. For an email you start in Gmail, put ${LOG_ADDRESS} in Bcc. ${left} left to send today.`
            : "Email isn't set up, so nothing can be sent from here."}
        </p>
        <span className="flex flex-wrap gap-2">
          <MarkAllRead kind="email_conversation" ids={conversations.map(({ id }) => id).filter((id) => unread.has(id))} />
          {conversations.length > 0 && compose}
        </span>
      </div>
      {conversations.length === 0 ? (
        <EmptyState icon={Mail} text="No emails yet. Emails you send the team, and their replies, show here." action={compose} />
      ) : (
        <Conversations conversations={conversations} path={path} timeZone={project.timezone} unread={unread} />
      )}
    </>
  );
}

function Conversations({ conversations, path, timeZone, unread }: { conversations: Conversation[]; path: string; timeZone: string; unread: Set<string> }) {
  return (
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
        values: [item.subject, null, item.last_activity_at, item.sent, item.received, item.problems + item.held],
        cells: [
          <RowLink key="subject" href={`${path}/${item.id}`}>
            <Unread unread={unread.has(item.id)}>{item.subject}</Unread>
          </RowLink>,
          item.people.length > 3 ? `${item.people.slice(0, 2).join(", ")} and ${item.people.length - 2} more` : item.people.join(", "),
          formatDateTime(item.last_activity_at, timeZone),
          item.sent,
          item.received,
          item.problems + item.held > 0 ? (
            <span key="problems" className="grid gap-1">
              {item.problems > 0 && <Status tone="danger">{item.problems}</Status>}
              {item.held > 0 && <Status tone="warn">{item.held} held: daily limit</Status>}
            </span>
          ) : (
            "None"
          ),
        ],
      }))}
    />
  );
}

function AppEmails({ emails, timeZone }: { emails: AppEmail[]; timeZone: string }) {
  if (emails.length === 0) return <EmptyState icon={Mail} text="The app hasn't sent any emails for this project yet" />;
  return (
    <DataTable
      caption="Emails sent by the app"
      sorted={2}
      columns={[{ label: "Kind", sort: "asc" }, { label: "To", wide: true, sort: "asc" }, { label: "Time", sort: "desc" }, { label: "Delivery", sort: "asc" }]}
      rows={emails.map(({ id, kind, name, address, at, status }) => {
        const { label, tone } = status === "queued" ? { label: "Waiting to be sent", tone: "neutral" as const } : deliveryLabels[status];
        return {
          key: `${kind} ${id}`,
          values: [appEmailKinds[kind], name ?? address, at, label],
          cells: [
            <span key="kind" className="font-medium">{appEmailKinds[kind]}</span>,
            <span key="to">
              {name ?? address}
              {name && <span className="block text-xs text-muted-foreground">{address}</span>}
            </span>,
            formatDateTime(at, timeZone),
            <Status key="status" tone={tone}>{label}</Status>,
          ],
        };
      })}
    />
  );
}
