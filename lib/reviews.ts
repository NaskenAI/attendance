import { z } from "zod";
import { formatDay } from "@/lib/dates";
import type { DeliveryStatus } from "@/lib/email-record";
import { shownName } from "@/lib/person-name";
import type { Cell, Table } from "@/lib/report-tables";

export const reviewPeriods = {
  "this-week": "This week",
  "last-week": "Last week",
  "30-days": "Last 30 days",
  "this-month": "This month",
  "last-month": "Last month",
  "project-start": "Since project start",
  all: "All time",
  custom: "Custom dates",
} as const;
type ReviewPeriod = keyof typeof reviewPeriods;

const date = z.iso.date().optional().catch(undefined);
const periodSchema = z
  .object({
    period: z.enum(Object.keys(reviewPeriods) as [ReviewPeriod, ...ReviewPeriod[]]).catch("30-days"),
    from: date,
    to: date,
  })
  .transform((choice) => (choice.period === "custom" ? choice : { period: choice.period, from: undefined, to: undefined }));
export type ReviewPeriodChoice = z.infer<typeof periodSchema>;
export const parseReviewPeriod = (params: Record<string, string | string[] | undefined>): ReviewPeriodChoice => periodSchema.parse(params);

export const MAX_REVIEWERS = 3;
export const MAX_NOTE = 500;

/** What request_review returns: the requests it made, or the rule that stopped them. */
export type RequestMade = { repo: string; ids: string[] };
export type RequestProblem = { problem: "asked"; names: string[] } | { problem: "requests"; left: number };

/** Where a request was made: here, or by asking for a reviewer on GitHub. */
export type RequestSource = "app" | "github";
export const requestSources: Record<RequestSource, string> = { app: "Asked here", github: "Asked on GitHub" };

/** What became of a request's email. "skipped" when nobody was emailed: email isn't set up, or it couldn't go. */
export type RequestEmailStatus = DeliveryStatus | "skipped";

/** After a request was made: why its email didn't go, for the message on Reviews. */
export const emailProblems = {
  limit: "They can see it here, but the site has sent all its emails for today, so nobody was emailed.",
  "service-limit": "They can see it here, but the email service's limit for today is reached, so nobody was emailed.",
  refused: "They can see it here, but the email service refused the email.",
  unsure: "They can see it here. The email service didn't answer, so the email may or may not have gone.",
} as const;
export type EmailProblem = keyof typeof emailProblems;

/** What email_review_requests returns: what the emails say. */
export type ReviewRequestEmail = {
  requester: string;
  reply_to: string;
  repo: string;
  number: number;
  title: string;
  url: string;
  files_changed: number;
  additions: number;
  deletions: number;
  recipients: { id: string; address: string }[];
};

/** What my_review_options returns. */
export type ReviewOptions = {
  connected: boolean;
  requests_left: number;
  pulls: {
    id: string;
    repo: string;
    number: number;
    title: string;
    draft: boolean;
    files_changed: number;
    additions: number;
    deletions: number;
    /** Teammates who were asked about it in the last 24 hours. */
    asked: string[];
    /** Teammates it already waits for on GitHub. */
    on_github: string[];
  }[];
  teammates: { id: string; name: string; has_email: boolean; connected: boolean }[];
};

type PullLink = { repo: string; number: number; title: string; url: string };
export type ReviewState = "approved" | "changes_requested" | "commented" | "dismissed";

/** What my_reviews returns. */
export type MyReviews = {
  connected: boolean;
  timezone: string;
  waiting: (PullLink & { from: string; since: string; source: RequestSource })[];
  requests: (PullLink & {
    state: "open" | "closed" | "merged";
    merged_at: string | null;
    merged_by: string | null;
    reviewers: {
      name: string;
      requested_at: string;
      email_status: RequestEmailStatus;
      source: RequestSource;
      state: ReviewState | null;
      reviewed_at: string | null;
    }[];
  })[];
  given: number;
  received: number;
  merged: number;
};

/** What project_reviews returns. GitHub accounts are matched to people below. */
export type ProjectReviews = {
  from: string | null;
  to: string | null;
  opened: number;
  merged: number;
  first_review_seconds: number | null;
  merge_seconds: number | null;
  people: { id: string; name: string; archived: boolean; moved?: boolean; github_id: number | null; waiting: number; response_seconds: number | null }[];
  activity: { github_id: number | null; login: string; kind: "opened" | "merged" | ReviewState; total: number }[];
  pairs: { author_id: number | null; author_login: string; reviewer_id: number | null; reviewer_login: string; total: number }[];
  merged_by: { github_id: number | null; login: string; total: number; unapproved: number }[];
  stale: (PullLink & { author_id: number | null; author_login: string; since: string })[];
};

/** What project_pull_requests returns, newest activity first. */
export type ProjectPulls = {
  from: string | null;
  to: string | null;
  timezone: string;
  people: { id: string; name: string; archived: boolean; moved?: boolean; github_id: number | null }[];
  pulls: (PullLink & {
    id: string;
    author_id: number | null;
    author_login: string;
    state: PullState;
    draft: boolean;
    created_at: string;
    merged_at: string | null;
    merged_by_id: number | null;
    merged_by_login: string | null;
    merged_in_period: boolean;
    activity_at: string;
    /** Each reviewer's latest decision, or their latest comment when there is none. */
    reviews: { github_id: number | null; login: string; state: ReviewState; submitted_at: string }[];
    /** The latest request to each person, made here or on GitHub. */
    requests: { employee_id: string; requested_at: string; email_status: RequestEmailStatus; source: RequestSource }[];
  })[];
};
export type PullState = "open" | "merged" | "closed";
export const pullStates: Record<PullState, string> = { open: "Open", merged: "Merged", closed: "Closed" };

const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

export const pullSize = ({ files_changed, additions, deletions }: { files_changed: number; additions: number; deletions: number }) =>
  `${plural(files_changed, "file")}, ${additions} added, ${deletions} removed`;

/** A length of time in its largest fitting unit: "40 minutes", "6 hours" or "1.5 days". */
export function formatLength(seconds: number) {
  const round = (value: number) => Math.round(value * 10) / 10;
  if (seconds < 3570) return plural(Math.max(1, Math.round(seconds / 60)), "minute");
  if (seconds < 86_400) return plural(round(seconds / 3600), "hour");
  return plural(round(seconds / 86_400), "day");
}

/** A whole number of minutes, hours or days, for how long something has waited. */
export function formatWait(since: string, now = Date.now()) {
  const minutes = Math.max(0, Math.floor((now - Date.parse(since)) / 60_000));
  if (minutes < 1) return "less than a minute";
  if (minutes < 60) return plural(minutes, "minute");
  if (minutes < 24 * 60) return plural(Math.floor(minutes / 60), "hour");
  return plural(Math.floor(minutes / (24 * 60)), "day");
}

/**
 * Someone in the report: an employee of the project, or a GitHub account from outside it. An outside account is
 * either someone's in the app who is on another project, or `unlinked`: nobody in the app has connected it.
 */
export type Reviewer = { key: string; name: string; outside: boolean; unlinked: boolean };

/** What to call an outside account. */
export const outsideLabel = ({ outside, unlinked }: Reviewer) =>
  !outside ? null : unlinked ? "Not linked to anyone in the app" : "Not on this project";

/** Every GitHub account the period's data mentions, to ask which are linked to anyone. */
export function githubIdsIn(reviews: ProjectReviews, pulls?: ProjectPulls) {
  const ids = [
    ...reviews.activity.map(({ github_id }) => github_id),
    ...reviews.pairs.flatMap(({ author_id, reviewer_id }) => [author_id, reviewer_id]),
    ...reviews.merged_by.map(({ github_id }) => github_id),
    ...reviews.stale.map(({ author_id }) => author_id),
    ...(pulls?.pulls ?? []).flatMap((pull) => [pull.author_id, pull.merged_by_id, ...pull.reviews.map(({ github_id }) => github_id)]),
  ];
  return [...new Set(ids.filter((id): id is number => id !== null))];
}
export type ReviewerRow = Reviewer & {
  opened: number;
  merged: number;
  approved: number;
  changes_requested: number;
  commented: number;
  dismissed: number;
  given: number;
  received: number;
  waiting: number | null;
  response_seconds: number | null;
};
/** Authors in rows, by reviewers or mergers in columns. */
export type ReviewGrid = { authors: Reviewer[]; reviewers: Reviewer[]; counts: Map<string, number> };

const byName = (a: Reviewer, b: Reviewer) => Number(a.outside) - Number(b.outside) || a.name.localeCompare(b.name, "en") || a.key.localeCompare(b.key);
export const pairKey = (author: Reviewer, reviewer: Reviewer) => `${author.key} ${reviewer.key}`;

type Person = ProjectPulls["people"][number];
const employee = ({ id, name, ...person }: Person): Reviewer => ({
  key: id,
  name: shownName({ full_name: name, ...person }),
  outside: false,
  unlinked: false,
});

/**
 * Finds whose GitHub account something came from. An account that is nobody's on this project goes by its username,
 * and `linked` says whether someone in the app has connected it.
 */
function matchAccounts(people: Person[], linked: ReadonlySet<number>) {
  const byAccount = new Map(people.flatMap((person) => (person.github_id === null ? [] : [[person.github_id, person] as const])));
  return (githubId: number | null, login: string): Reviewer => {
    const person = githubId === null ? undefined : byAccount.get(githubId);
    if (person) return employee(person);
    return { key: `github-${githubId ?? login}`, name: login, outside: true, unlinked: githubId === null || !linked.has(githubId) };
  };
}

function makeGrid(pairs: { author: Reviewer; reviewer: Reviewer; total: number }[]): ReviewGrid {
  const authors = new Map<string, Reviewer>();
  const reviewers = new Map<string, Reviewer>();
  const counts = new Map<string, number>();
  for (const { author, reviewer, total } of pairs) {
    // Someone who changed their username keeps the first one found.
    if (!authors.has(author.key)) authors.set(author.key, author);
    if (!reviewers.has(reviewer.key)) reviewers.set(reviewer.key, reviewer);
    const key = pairKey(author, reviewer);
    counts.set(key, (counts.get(key) ?? 0) + total);
  }
  return { authors: [...authors.values()].sort(byName), reviewers: [...reviewers.values()].sort(byName), counts };
}

/** Puts names to the numbers. Everything is sorted by name: nobody is ranked. */
export function reviewReport({ people, activity, pairs, merged_by, stale }: ProjectReviews, linked: ReadonlySet<number> = new Set()) {
  const find = matchAccounts(people, linked);
  const rows = new Map<string, ReviewerRow>();
  const rowOf = (who: Reviewer) => {
    let row = rows.get(who.key);
    if (!row) {
      const counts = { opened: 0, merged: 0, approved: 0, changes_requested: 0, commented: 0, dismissed: 0, given: 0, received: 0 };
      row = { ...who, ...counts, waiting: null, response_seconds: null };
      rows.set(who.key, row);
    }
    return row;
  };

  for (const person of people) {
    // Someone who has left is listed only for what they did in the period.
    if (!person.archived) Object.assign(rowOf(employee(person)), { waiting: person.waiting, response_seconds: person.response_seconds });
  }
  for (const { github_id, login, kind, total } of activity) {
    const row = rowOf(find(github_id, login));
    row[kind] += total;
    if (kind !== "opened" && kind !== "merged") row.given += total;
  }
  const named = pairs.map((pair) => ({
    author: find(pair.author_id, pair.author_login),
    reviewer: find(pair.reviewer_id, pair.reviewer_login),
    total: pair.total,
  }));
  for (const { author, total } of named) rowOf(author).received += total;

  const mergers = new Map<string, Reviewer & { total: number; unapproved: number }>();
  for (const { github_id, login, total, unapproved } of merged_by) {
    const who = find(github_id, login);
    const before = mergers.get(who.key) ?? { ...who, total: 0, unapproved: 0 };
    mergers.set(who.key, { ...before, total: before.total + total, unapproved: before.unapproved + unapproved });
  }
  return {
    rows: [...rows.values()].sort(byName),
    grid: makeGrid(named),
    mergers: [...mergers.values()].sort(byName),
    stale: stale.map((pull) => ({ ...pull, author: find(pull.author_id, pull.author_login) })),
  };
}
export type ReviewReport = ReturnType<typeof reviewReport>;

const pullFilterSchema = z.object({
  person: z.string().max(100).optional().catch(undefined),
  state: z.enum(Object.keys(pullStates) as [PullState, ...PullState[]]).optional().catch(undefined),
});
export type PullFilter = z.infer<typeof pullFilterSchema>;
export const parsePullFilter = (params: Record<string, string | string[] | undefined>): PullFilter => pullFilterSchema.parse(params);

/** The pull requests with people's names, those that match the filter, and who merged whose in the period. */
export function pullReport({ people, pulls }: ProjectPulls, { person, state }: PullFilter = {}, linked: ReadonlySet<number> = new Set()) {
  const find = matchAccounts(people, linked);
  const byId = new Map(people.map((one) => [one.id, employee(one)]));
  const all = pulls.map((pull) => ({
    ...pull,
    author: find(pull.author_id, pull.author_login),
    merger: pull.merged_at ? find(pull.merged_by_id, pull.merged_by_login ?? "ghost") : null,
    reviews: pull.reviews.map((review) => ({ ...review, who: find(review.github_id, review.login) })),
    requests: pull.requests.flatMap((request) => {
      const who = byId.get(request.employee_id);
      return who ? [{ ...request, who }] : [];
    }),
  }));
  // Everyone to choose from: the project's people, and any other account in the list.
  const everyone = new Map(people.filter(({ archived }) => !archived).map((one) => [one.id, employee(one)]));
  const involved = (pull: (typeof all)[number]) => [pull.author, ...(pull.merger ? [pull.merger] : []), ...pull.reviews.map(({ who }) => who)];
  for (const pull of all) for (const who of involved(pull)) everyone.set(who.key, who);
  return {
    pulls: all.filter((pull) => (!state || pull.state === state) && (!person || involved(pull).some(({ key }) => key === person))),
    people: [...everyone.values()].sort(byName),
    merges: makeGrid(all.flatMap(({ merged_in_period, author, merger }) => (merged_in_period && merger ? [{ author, reviewer: merger, total: 1 }] : []))),
  };
}
export type ListedPull = ReturnType<typeof pullReport>["pulls"][number];

export function reviewDates({ period }: ReviewPeriodChoice, { from, to }: Pick<ProjectReviews, "from" | "to">) {
  if (period === "30-days") return "In the last 30 days";
  if (period !== "custom") return reviewPeriods[period];
  if (from && to) return from === to ? `On ${formatDay(from)}` : `From ${formatDay(from)} to ${formatDay(to)}`;
  if (from) return `Since ${formatDay(from)}`;
  return to ? `Up to ${formatDay(to)}` : "So far";
}

/** The period in one sentence. */
export function reviewSentence(choice: ReviewPeriodChoice, data: ProjectReviews) {
  const times = [
    data.first_review_seconds !== null && `${formatLength(data.first_review_seconds)} to first review`,
    data.merge_seconds !== null && `${formatLength(data.merge_seconds)} to merge`,
  ].filter((part) => part !== false);
  const median = times.length > 0 ? `, a median of ${times.join(" and ")}` : "";
  return `${reviewDates(choice, data)}: ${plural(data.opened, "pull request")} opened, ${data.merged} merged${median}.`;
}

const fullName = (who: Reviewer) => {
  const label = outsideLabel(who);
  return label ? `${who.name} (${label.toLowerCase()})` : who.name;
};

/** For the downloads. */
export const reviewTables = {
  reviews: ({ rows }: ReviewReport): Table => ({
    columns: [
      "Person", "Pull requests opened", "Pull requests merged", "Reviews given", "Approved", "Changes requested", "Commented", "Dismissed",
      "Reviews received", "Requests waiting on them", "Median hours to first review after a request",
    ],
    rows: rows.map((row): Cell[] => [
      fullName(row), row.opened, row.merged, row.given, row.approved, row.changes_requested, row.commented, row.dismissed,
      row.received, row.waiting, row.response_seconds === null ? null : Math.round(row.response_seconds / 360) / 10,
    ]),
  }),
  "review-pairs": ({ grid }: ReviewReport): Table => ({
    columns: ["Author", ...grid.reviewers.map((reviewer) => `Reviewed by ${fullName(reviewer)}`)],
    rows: grid.authors.map((author): Cell[] => [
      fullName(author), ...grid.reviewers.map((reviewer) => grid.counts.get(pairKey(author, reviewer)) ?? null),
    ]),
  }),
};
export type ReviewTable = keyof typeof reviewTables;
