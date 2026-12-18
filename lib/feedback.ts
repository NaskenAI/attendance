import { z } from "zod";
import type { StatusTone } from "@/components/status";
import type { Table } from "@/lib/report-tables";

export type FeedbackKind = "bug" | "idea";
export type FeedbackImpact = "blocks" | "slows" | "nice";
export type FeedbackStatus =
  "new" | "planned" | "in_progress" | "done" | "wont_do";

/** A request as feedback_json gives it. The sender's name only reaches the owner. */
export type Feedback = {
  id: string;
  kind: FeedbackKind;
  title: string;
  details: string | null;
  impact: FeedbackImpact;
  page: string | null;
  app_version: string | null;
  time_zone: string | null;
  browser: string | null;
  has_screenshot: boolean;
  status: FeedbackStatus;
  status_reason: string | null;
  fixed_in: string | null;
  fixed_on: string | null;
  sender_role: "employee" | "manager";
  created_at: string;
  updated_at: string;
  mine: boolean;
  unseen: boolean;
  sender: string | null;
  sender_id: string | null;
  last_reply: { note: string; at: string; by: string; mine: boolean } | null;
};
export type FeedbackThread = Feedback & {
  can_reply: boolean;
  can_set_status: boolean;
  screenshot: string | null;
  events: {
    at: string;
    kind: "reply" | "status";
    status: FeedbackStatus | null;
    note: string | null;
    fixed_in: string | null;
    by: string;
    by_owner: boolean;
  }[];
};

export const kinds: Record<
  FeedbackKind,
  { label: string; prompt: string; ask: string }
> = {
  bug: {
    label: "Something is broken",
    prompt: "What did you do, what did you expect, what happened instead?",
    ask: "Fix this bug in the Attendance app",
  },
  idea: {
    label: "Idea or new feature",
    prompt: "What would you like, and what would it help you do?",
    ask: "Build this feature in the Attendance app",
  },
};
export const impacts: Record<FeedbackImpact, string> = {
  blocks: "Blocks me",
  slows: "Slows me down",
  nice: "Nice to have",
};
export const statuses: Record<
  FeedbackStatus,
  { label: string; tone: StatusTone }
> = {
  new: { label: "New", tone: "warn" },
  planned: { label: "Planned", tone: "neutral" },
  in_progress: { label: "In progress", tone: "neutral" },
  done: { label: "Done", tone: "good" },
  wont_do: { label: "Won't do", tone: "neutral" },
};

/**
 * The page someone came from, as a path on this site. Anything else, such as a full address, "//other.site" or a
 * backslash some browsers read as a slash, is dropped. The query and the fragment are dropped too.
 */
export function feedbackPage(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const path = value.split(/[?#]/, 1)[0];
  if (
    path.length > 200 ||
    !/^\/([A-Za-z0-9._~!$&'()*+,;=:@%-][A-Za-z0-9._~!$&'()*+,;=:@%/-]*)?$/.test(
      path,
    )
  )
    return null;
  return path;
}

/** The browser and system in a few words, from the user agent. Nothing else about the device is kept. */
export function browserSummary(agent: string) {
  const browser =
    (
      [
        [/Edg\/(\d+)/, "Edge"],
        [/OPR\/(\d+)/, "Opera"],
        [/Firefox\/(\d+)/, "Firefox"],
        [/CriOS\/(\d+)/, "Chrome"],
        [/Chrome\/(\d+)/, "Chrome"],
        [/Version\/(\d+)[.\d]* (Mobile\/\S+ )?Safari/, "Safari"],
      ] as const
    )
      .map(([pattern, name]) => {
        const match = agent.match(pattern);
        return match && `${name} ${match[1]}`;
      })
      .find(Boolean) ?? "Another browser";
  const system = /iPhone|iPad/.test(agent)
    ? "iOS"
    : /Android/.test(agent)
      ? "Android"
      : /CrOS/.test(agent)
        ? "ChromeOS"
        : /Mac OS X|Macintosh/.test(agent)
          ? "macOS"
          : /Windows/.test(agent)
            ? "Windows"
            : /Linux/.test(agent)
              ? "Linux"
              : "another system";
  return `${browser} on ${system}`;
}

export const screenshotLimit = 5 * 1024 * 1024;
const signatures = {
  "image/png": [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
  "image/jpeg": [0xff, 0xd8, 0xff],
} as const;

/** Why a file can't be the screenshot, or null. The first bytes must match the type, so a renamed file is refused. */
export function screenshotProblem(
  file: { type: string; size: number },
  head: Uint8Array,
) {
  if (!(file.type in signatures)) return "Choose a PNG or JPEG image";
  if (file.size > screenshotLimit) return "Choose an image of 5 MB or less";
  if (
    file.size === 0 ||
    !signatures[file.type as keyof typeof signatures].every(
      (byte, index) => head[index] === byte,
    )
  ) {
    return "This file isn't a PNG or JPEG image";
  }
  return null;
}

const emailPattern = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

/**
 * What "Copy for Claude Code" puts on the clipboard. The sender is only "an employee" or "a manager": their name is
 * replaced wherever it appears, and so is any email address.
 */
export function claudePrompt(request: Feedback) {
  const who = request.sender_role === "manager" ? "a manager" : "an employee";
  const names = (request.sender ?? "")
    .split(/\s+/)
    .filter((part) => part.length > 1);
  const clean = (text: string) =>
    [request.sender ?? "", ...names]
      .filter(Boolean)
      .reduce(
        (result, name) =>
          result.replace(
            new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"),
            who,
          ),
        text,
      )
      .replace(emailPattern, "[email address removed]");
  return [
    kinds[request.kind].ask,
    "",
    `Title: ${clean(request.title)}`,
    `Details: ${request.details ? clean(request.details) : "None given"}`,
    `Impact: ${impacts[request.impact]}`,
    `Page: ${request.page ?? "Not known"}`,
    `App version: ${request.app_version ?? "Not known"}`,
    `Time zone: ${request.time_zone ?? "Not known"}`,
    `Browser: ${request.browser ?? "Not known"}`,
    `Sent by: ${who}`,
    "",
    "Work on main in a new branch, add tests, open a pull request, and don't merge it.",
  ].join("\n");
}

const date = z.iso.date().optional().catch(undefined);
const inboxSchema = z.object({
  kind: z.enum(["bug", "idea"]).optional().catch(undefined),
  status: z
    .enum(["new", "planned", "in_progress", "done", "wont_do"])
    .optional()
    .catch(undefined),
  impact: z.enum(["blocks", "slows", "nice"]).optional().catch(undefined),
  sender: z.uuid().optional().catch(undefined),
  from: date,
  to: date,
  q: z.string().trim().max(100).optional().catch(undefined),
});
export type InboxFilter = z.infer<typeof inboxSchema>;
export const parseInboxFilter = (
  params: Record<string, string | string[] | undefined>,
): InboxFilter => inboxSchema.parse(params);

/** The inbox as a download. */
export function feedbackTable(requests: Feedback[]): Table {
  return {
    columns: [
      "Sent",
      "Type",
      "Title",
      "Impact",
      "Status",
      "Sender",
      "Page",
      "App version",
      "Fixed in",
      "Fixed on",
    ],
    rows: requests.map((request) => [
      request.created_at.slice(0, 10),
      kinds[request.kind].label,
      request.title,
      impacts[request.impact],
      statuses[request.status].label,
      request.sender,
      request.page,
      request.app_version,
      request.fixed_in,
      request.fixed_on,
    ]),
  };
}
