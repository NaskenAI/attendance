import { DataTable, RowLink } from "@/components/data-table";
import { Status } from "@/components/status";
import { Unread } from "@/components/unread";
import { formatDay } from "@/lib/dates";
import { impacts, kinds, statuses, type Feedback } from "@/lib/feedback";

/** Requests, newest first, each opening its thread. The sender column is for the owner. */
export function FeedbackTable({ caption, requests, owner = false, unread }: { caption: string; requests: Feedback[]; owner?: boolean; unread: Set<string> }) {
  return (
    <DataTable
      caption={caption}
      sorted={owner ? 5 : 3}
      columns={[
        { label: "Request", wide: true },
        { label: "Type", sort: "asc" },
        ...(owner ? [{ label: "Impact", sort: "asc" as const }, { label: "Sender", sort: "asc" as const }] : [{ label: "Last reply" }]),
        { label: "Status", sort: "asc" },
        { label: "Sent", sort: "desc" },
      ]}
      rows={requests.map((request) => ({
        key: request.id,
        opens: true,
        values: [request.title, kinds[request.kind].label, ...(owner ? [impacts[request.impact], request.sender] : [null]), statuses[request.status].label, request.created_at],
        cells: [
          <RowLink key="title" href={`/feedback/${request.id}`}>
            <Unread unread={unread.has(request.id) || (!owner && request.unseen)}>{request.title}</Unread>
          </RowLink>,
          kinds[request.kind].label,
          ...(owner
            ? [impacts[request.impact], request.sender]
            : [
                request.last_reply ? (
                  <span key="reply" className="line-clamp-2 break-words">
                    {request.last_reply.mine ? "You" : request.last_reply.by}: {request.last_reply.note}
                  </span>
                ) : (
                  <span key="none" className="text-muted-foreground">
                    No replies yet
                  </span>
                ),
              ]),
          <Status key="status" tone={statuses[request.status].tone}>
            {request.status === "done" && request.fixed_on ? `Fixed on ${formatDay(request.fixed_on)}` : statuses[request.status].label}
          </Status>,
          formatDay(request.created_at.slice(0, 10)),
        ],
      }))}
    />
  );
}
