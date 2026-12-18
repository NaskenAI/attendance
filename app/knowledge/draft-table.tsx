import { DataTable, RowLink } from "@/components/data-table";
import { Status } from "@/components/status";
import { Unread } from "@/components/unread";
import { formatDay } from "@/lib/dates";
import { draftStatuses, type KnowledgeDraft } from "@/lib/knowledge";

export function DraftTable({ caption, drafts, writer = false, unread }: { caption: string; drafts: KnowledgeDraft[]; writer?: boolean; unread?: Set<string> }) {
  return (
    <DataTable
      caption={caption}
      sorted={writer ? 4 : 3}
      columns={[
        { label: "Draft", wide: true },
        { label: "Where" },
        ...(writer ? [{ label: "Writer", sort: "asc" as const }] : []),
        { label: "Status", sort: "asc" },
        { label: "Updated", sort: "desc" },
      ]}
      rows={drafts.map((draft) => ({
        key: draft.id,
        opens: true,
        values: [draft.title, null, ...(writer ? [draft.writer] : []), draftStatuses[draft.status].label, draft.updated_at],
        cells: [
          <span key="title">
            <RowLink href={`/knowledge/drafts/${draft.id}`}>
              <Unread unread={Boolean(unread?.has(draft.id))}>{draft.title}</Unread>
            </RowLink>
            <span className="block text-xs text-muted-foreground">{draft.page_id ? "Suggested edit" : "New page"}</span>
          </span>,
          `${draft.project ?? "Company"}, ${draft.section}`,
          ...(writer ? [draft.writer ?? "Someone who left"] : []),
          <Status key="status" tone={draftStatuses[draft.status].tone}>
            {draftStatuses[draft.status].label}
          </Status>,
          formatDay(draft.updated_at.slice(0, 10)),
        ],
      }))}
    />
  );
}
