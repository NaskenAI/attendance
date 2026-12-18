import { DataTable, RowLink } from "@/components/data-table";
import { Status } from "@/components/status";
import { Unread } from "@/components/unread";
import { formatDay } from "@/lib/dates";
import { workStatus, type Blocker, type WorkItem } from "@/lib/work";

/** Items, each opening its own page. */
export function ItemTable({ caption, items, show, unread }: { caption: string; items: WorkItem[]; show: "assignee" | "creator" | "both"; unread?: Set<string> }) {
  return (
    <DataTable
      caption={caption}
      sorted={3}
      columns={[
        { label: "Work item", sort: "asc", wide: true },
        ...(show !== "assignee" ? [{ label: "Asked by", sort: "asc" as const }] : []),
        ...(show !== "creator" ? [{ label: "Assigned to", sort: "asc" as const }] : []),
        { label: "Due", sort: "asc" },
        { label: "State" },
      ]}
      rows={items.map((item) => {
        const status = workStatus(item);
        return {
          key: item.id,
          opens: true,
          values: [item.title, ...(show !== "assignee" ? [item.creator] : []), ...(show !== "creator" ? [item.assignee] : []), item.due_on, null],
          cells: [
            <span key="title">
              <RowLink href={`/work/${item.id}`}>
                <Unread unread={Boolean(unread?.has(item.id))}>{item.title}</Unread>
              </RowLink>
              <span className="block text-xs text-muted-foreground">{item.project}</span>
            </span>,
            ...(show !== "assignee" ? [item.creator] : []),
            ...(show !== "creator" ? [item.assignee] : []),
            formatDay(item.due_on),
            <Status key="state" tone={status.tone}>
              {status.label}
            </Status>,
          ],
        };
      })}
    />
  );
}

export function BlockerTable({ caption, blockers, resolved = false, unread }: { caption: string; blockers: Blocker[]; resolved?: boolean; unread?: Set<string> }) {
  return (
    <DataTable
      caption={caption}
      columns={[
        { label: "Blocked", wide: true },
        { label: "Raised by", sort: "asc" },
        { label: resolved ? "Resolved" : "Raised", sort: "desc" },
        { label: resolved ? "Resolved by" : "Who's on it" },
      ]}
      rows={blockers.map((blocker) => ({
        key: blocker.id,
        opens: true,
        values: [blocker.what, blocker.raiser, resolved ? blocker.resolved_at : blocker.created_at, null],
        cells: [
          <span key="what">
            <RowLink href={`/work/blockers/${blocker.id}`}>
              <Unread unread={Boolean(unread?.has(blocker.id))}>{blocker.what}</Unread>
            </RowLink>
            <span className="block text-xs text-muted-foreground">{blocker.project}</span>
          </span>,
          blocker.raiser,
          formatDay((resolved ? blocker.resolved_at : blocker.created_at)!.slice(0, 10)),
          resolved ? blocker.resolver : (blocker.taker ?? <span key="nobody" className="text-muted-foreground">Nobody yet</span>),
        ],
      }))}
    />
  );
}
