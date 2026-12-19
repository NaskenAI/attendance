/** What kinds of item have read markers. The same list as the database's check. */
export const readKinds = ["work_item", "blocker", "review_request", "feedback", "knowledge_page", "knowledge_draft", "weekly_report", "email_conversation"] as const;
export type ReadKind = (typeof readKinds)[number];

export type TodoEntry = {
  key: string;
  kind: string;
  title: string;
  detail: string;
  href: string;
  at: string | null;
  overdue: boolean;
  days?: number;
  hideable: boolean;
};
export type NewsEntry = { key: string; kind: ReadKind; id: string; title: string; detail: string; by: string | null; href: string; at: string };

export type Attention = {
  todo: TodoEntry[];
  news: NewsEntry[];
  total: number;
  counts: { reviews: number; work: number; feedback: number; inbox: number; knowledge: number; reports: number; email: number };
  open_panel: boolean;
  show_tips: boolean;
  morning_email: boolean;
  dismissed: string[];
};

export const noAttention: Attention = {
  todo: [],
  news: [],
  total: 0,
  counts: { reviews: 0, work: 0, feedback: 0, inbox: 0, knowledge: 0, reports: 0, email: 0 },
  open_panel: false,
  show_tips: true,
  morning_email: false,
  dismissed: [],
};

/** The browser tab's title with the number of things that need the viewer, e.g. "(3) Attendance". */
export function titleWithCount(title: string, total: number) {
  const plain = title.replace(/^\(\d+\) /, "");
  return total > 0 ? `(${total}) ${plain}` : plain;
}

/** Which sidebar addresses show which unread count. */
export function unreadFor(href: string, counts: Attention["counts"], role: string) {
  // An employee's work, reviews, team reports and (for a tech lead) team email are all tabs of their project.
  if (href === "/my/project") return counts.work + counts.reviews + counts.reports + counts.email;
  if (href === "/work") return counts.work;
  if (href === "/knowledge") return counts.knowledge;
  if (href === "/feedback/inbox") return counts.inbox;
  // Team email lives under the project, so under Projects.
  if (href === "/projects" && role !== "employee") return counts.email;
  return 0;
}
