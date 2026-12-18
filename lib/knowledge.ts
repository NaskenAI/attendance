import type { Table } from "@/lib/report-tables";

export type KnowledgePage = {
  id: string;
  title: string;
  section_id: string;
  section: string;
  project_id: string | null;
  project: string | null;
  version: number;
  archived: boolean;
  position: number;
  required: "everyone" | "project" | null;
  required_project_id: string | null;
  author: string | null;
  updated_by: string | null;
  updated_at: string;
  created_at: string;
  must_confirm: boolean;
  confirmed_at: string | null;
};
export type KnowledgeAnswer = { id: string; body: string; by: string | null; at: string; accepted: boolean; folded_version: number | null };
export type KnowledgeFull = KnowledgePage & {
  body: string;
  can_publish: boolean;
  questions: { id: string; body: string; by: string | null; at: string; answers: KnowledgeAnswer[] }[];
};
export type KnowledgeHome = {
  sections: { id: string; title: string; archived: boolean; pages: KnowledgePage[] }[];
  projects: { id: string; name: string; pages: KnowledgePage[] }[];
  required: KnowledgePage[];
  recent: { page_id: string; title: string; project: string | null; number: number; change: Change; by: string | null; at: string }[];
  manages_sections: boolean;
  publishes: boolean;
  to_review: number;
};
export type Change = "created" | "small_fix" | "rules_changed";
export type KnowledgeVersion = {
  number: number;
  title: string;
  change: Change;
  note: string | null;
  restored_from: number | null;
  from_suggestion: boolean;
  author: string | null;
  published_by: string | null;
  at: string;
};
export type DraftStatus = "draft" | "submitted" | "changes_requested" | "published" | "declined";
export type KnowledgeDraft = {
  id: string;
  page_id: string | null;
  base_version: number | null;
  section_id: string;
  section: string;
  project_id: string | null;
  project: string | null;
  title: string;
  note: string | null;
  status: DraftStatus;
  review_note: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  writer: string | null;
  mine: boolean;
  published_page_id: string | null;
  created_at: string;
  updated_at: string;
};
export type KnowledgeDraftFull = KnowledgeDraft & { body: string; can_review: boolean; current: { title: string; body: string; version: number } | null };
export type KnowledgeScopes = {
  sections: { id: string; title: string }[];
  projects: { id: string; name: string; publishes: boolean }[];
  publishes_company: boolean;
};

export const changes: Record<Change, string> = { created: "Created", small_fix: "Small fix", rules_changed: "Changed the rules" };
export const draftStatuses: Record<DraftStatus, { label: string; tone: "neutral" | "warn" | "good" }> = {
  draft: { label: "Draft", tone: "neutral" },
  submitted: { label: "Waiting for review", tone: "neutral" },
  changes_requested: { label: "Changes asked for", tone: "warn" },
  published: { label: "Published", tone: "good" },
  declined: { label: "Declined", tone: "neutral" },
};

/** Who has confirmed a required page, as a download. */
export function readersTable(people: { name: string; confirmed_at: string | null }[]): Table {
  return {
    columns: ["Name", "Confirmed the current version", "Confirmed on"],
    rows: people.map((person) => [person.name, person.confirmed_at ? "Yes" : "No", person.confirmed_at?.slice(0, 10) ?? null]),
  };
}
