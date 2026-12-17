import Link from "next/link";
import { DataTable } from "@/components/data-table";
import { Status } from "@/components/status";
import { formatDateTime } from "@/lib/dates";
import { answerProblems, deliveryLabels, type DeliveryStatus, type RecordedEmail } from "@/lib/email-record";

type Props = {
  caption: string;
  emails: RecordedEmail[];
  timeZone: string;
  /** Links each subject to its conversation, under this address. */
  conversations?: string;
};

/** Emails as rows: who, when and what became of them. What they said is not kept. */
export function EmailRows({ caption, emails, timeZone, conversations }: Props) {
  return (
    <DataTable
      caption={caption}
      columns={[
        { label: "From" },
        { label: "To", wide: true },
        ...(conversations ? [{ label: "Subject", wide: true }] : []),
        { label: "Time" },
        { label: "Attachments", wide: true },
        { label: "Delivery" },
      ]}
      rows={emails.map((email) => ({
        key: email.id,
        cells: [
          <span key="from">
            <span className="font-medium">{email.from}</span>
            <span className="block text-xs text-muted-foreground">{email.direction === "received" ? "Received" : email.problem ? "Answer from Gmail" : "Sent"}</span>
          </span>,
          <People key="to" recipients={email.recipients} />,
          ...(conversations
            ? [
                <Link key="subject" href={`${conversations}/${email.conversation_id}`} className="link">
                  {email.subject}
                </Link>,
              ]
            : []),
          formatDateTime(email.happened_at, timeZone),
          email.attachment_names.length > 0 ? `${email.attachment_names.length}: ${email.attachment_names.join(", ")}` : "",
          email.problem ? (
            <Status key="delivery" tone="danger">
              Not delivered: {answerProblems[email.problem]}
            </Status>
          ) : (
            <Delivery key="delivery" recipients={email.recipients} />
          ),
        ],
      }))}
    />
  );
}

type Recipients = { recipients: RecordedEmail["recipients"] };

function People({ recipients }: Recipients) {
  const names = recipients.map(({ name }) => name).join(", ");
  if (recipients.length <= 3) return names;
  return (
    <details>
      <summary className="link inline-flex cursor-pointer list-none items-center pointer-coarse:min-h-11 [&::-webkit-details-marker]:hidden">{recipients.length} people</summary>
      <span className="block text-muted-foreground">{names}</span>
    </details>
  );
}

/** One line for each outcome, naming the people when something went wrong. */
function Delivery({ recipients }: Recipients) {
  const byStatus = Map.groupBy(recipients, ({ status }) => status);
  return (
    <span className="grid gap-1">
      {(Object.keys(deliveryLabels) as DeliveryStatus[]).map((status) => {
        const people = byStatus.get(status);
        if (!people) return null;
        const { label, tone } = deliveryLabels[status];
        const detail = recipients.length === 1 ? "" : tone === "danger" ? `: ${people.map(({ name }) => name).join(", ")}` : ` to ${people.length}`;
        return (
          <Status key={status} tone={tone}>
            {label}
            {detail}
          </Status>
        );
      })}
    </span>
  );
}
