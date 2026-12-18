import { describe, expect, it } from "vitest";
import { formatLength, formatWait, githubIdsIn, outsideLabel, parseReviewPeriod, pullReport, pullSize, reviewReport, reviewTables, type ProjectPulls, type ProjectReviews } from "@/lib/reviews";

it("writes lengths of time in plain units", () => {
  const cases: [number, string][] = [[10, "1 minute"], [40 * 60, "40 minutes"], [3599, "1 hour"], [6 * 3600, "6 hours"], [1.5 * 86_400, "1.5 days"], [86_400, "1 day"]];
  for (const [seconds, text] of cases) expect(formatLength(seconds)).toBe(text);
  const now = Date.parse("2026-12-17T12:00:00Z");
  const waits: [string, string][] = [["2026-12-17T11:59:40Z", "less than a minute"], ["2026-12-17T11:48:00Z", "12 minutes"], ["2026-12-16T12:30:00Z", "23 hours"], ["2026-12-14T11:00:00Z", "3 days"]];
  for (const [since, text] of waits) expect(formatWait(since, now)).toBe(text);
  expect(pullSize({ files_changed: 1, additions: 3, deletions: 0 })).toBe("1 file, 3 added, 0 removed");
});

it("ignores a period it does not know", () => {
  expect(parseReviewPeriod({ period: "forever", from: "2026-12-01" })).toEqual({ period: "30-days" });
  expect(parseReviewPeriod({ period: "custom", from: "2026-12-01", to: "x" })).toEqual({ period: "custom", from: "2026-12-01", to: undefined });
});

describe("the report", () => {
  const person = (id: string, name: string, github_id: number | null, archived = false) => ({ id, name, archived, github_id, waiting: 0, response_seconds: null });
  const data: ProjectReviews = {
    from: null, to: null, opened: 0, merged: 0, first_review_seconds: null, merge_seconds: null, merged_by: [], stale: [],
    people: [person("b", "Ben", 2), person("a", "Asha", 1), person("c", "Chitra", null), person("d", "Dev", 4, true), person("e", "Esha", 6, true)],
    // Someone who changed their username has rows under both.
    activity: [{ github_id: 9, login: "old", kind: "approved", total: 1 }, { github_id: 9, login: "new", kind: "commented", total: 2 }, { github_id: 4, login: "d", kind: "opened", total: 1 }],
    pairs: [{ author_id: 4, author_login: "d", reviewer_id: 9, reviewer_login: "old", total: 1 }, { author_id: 4, author_login: "d", reviewer_id: 9, reviewer_login: "new", total: 2 }],
  };
  it("is sorted by name, lists people who left only for what they did, and joins one account's usernames", () => {
    const { rows, grid } = reviewReport(data);
    expect(rows.map(({ name, given, received }) => [name, given, received])).toEqual([
      ["Asha", 0, 0], ["Ben", 0, 0], ["Chitra", 0, 0], ["Dev (archived)", 0, 3], ["old", 3, 0],
    ]);
    expect([...grid.counts.values()]).toEqual([3]);
    expect(grid.reviewers).toHaveLength(1);
  });
  it("downloads the same numbers", () => {
    // Account 9 is someone's in the app, on another project.
    const report = reviewReport(data, new Set([9]));
    expect(reviewTables.reviews(report).rows.at(-1)).toEqual(["old (not on this project)", 0, 0, 3, 1, 0, 2, 0, 0, null, null]);
    expect(reviewTables["review-pairs"](report)).toEqual({ columns: ["Author", "Reviewed by old (not on this project)"], rows: [["Dev (archived)", 3]] });
  });
  it("tells an account on another project from one that nobody in the app has linked", () => {
    expect(githubIdsIn(data)).toEqual([9, 4]);
    const elsewhere = reviewReport(data, new Set([9])).rows.find(({ name }) => name === "old")!;
    const nobody = reviewReport(data, new Set()).rows.find(({ name }) => name === "old")!;
    expect([outsideLabel(elsewhere), outsideLabel(nobody)]).toEqual(["Not on this project", "Not linked to anyone in the app"]);
    expect(reviewTables.reviews(reviewReport(data)).rows.at(-1)?.[0]).toBe("old (not linked to anyone in the app)");
    // The project's own people are neither.
    expect(outsideLabel(reviewReport(data).rows[0])).toBeNull();
  });
  it("splits the pull request filter the same way", () => {
    const pulls = {
      timezone: "UTC",
      people: [{ id: "a", name: "Asha", archived: false, github_id: 1 }],
      pulls: [
        { author_id: 7, author_login: "elsewhere", merged_at: null, merged_by_id: null, merged_by_login: null, merged_in_period: false, state: "open", reviews: [{ github_id: null, login: "ghost", state: "commented", submitted_at: "2026-12-01T00:00:00Z" }], requests: [] },
      ],
    } as unknown as ProjectPulls;
    const { people } = pullReport(pulls, {}, new Set([7]));
    expect(people.map((who) => [who.name, outsideLabel(who)])).toEqual([["Asha", null], ["elsewhere", "Not on this project"], ["ghost", "Not linked to anyone in the app"]]);
  });
});
