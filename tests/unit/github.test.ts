import { execFileSync } from "node:child_process";
import { createPublicKey, generateKeyPairSync, verify } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseRepository } from "@/lib/activity";
import { checkSummary, summaryItems } from "@/lib/activity-summary";
import { appToken, collectActivity, identify, isGitHubReady, readPullRequests, startConnection } from "@/lib/github";

const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const pem = privateKey.export({ type: "pkcs1", format: "pem" }).toString();
const week = { from: "2026-12-13T18:30:00+00:00", until: "2026-12-20T18:30:00+00:00" };
const signal = () => AbortSignal.timeout(5000);

type Handler = (path: string, init: RequestInit) => unknown;
const fakeGitHub = (handler: Handler) =>
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    const answer = handler(new URL(url).pathname, init);
    return answer === undefined ? new Response("{}", { status: 404 }) : Response.json(answer);
  }));

beforeEach(() => {
  vi.stubEnv("DATA_API_SIGNING_KEY", "x");
  vi.stubEnv("GITHUB_APP_ID", "123");
  vi.stubEnv("GITHUB_APP_INSTALLATION_ID", "9");
  vi.stubEnv("GITHUB_APP_CLIENT_ID", "client");
  vi.stubEnv("GITHUB_APP_CLIENT_SECRET", "hush");
  vi.stubEnv("GITHUB_APP_PRIVATE_KEY", pem.replaceAll("\n", "\\n"));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const page = (nodes: unknown[], hasNextPage = false) => ({ pageInfo: { hasNextPage, endCursor: "next" }, nodes });
const commit = (oid: string, committedDate: string, message = "Fix") => ({ oid, message, committedDate, additions: 1, deletions: 0, changedFilesIfAvailable: 1 });
const branch = (name: string, commits: unknown[], more = false) => ({ name, target: { history: page(commits, more) } });
const pull = (number: number, values: object) => ({
  number, title: `PR ${number}`, state: "OPEN", updatedAt: "2026-12-16T00:00:00Z", createdAt: "2026-12-01T00:00:00Z",
  mergedAt: null, closedAt: null, bodyText: "", author: { databaseId: 7 }, files: { nodes: [] }, reviews: { nodes: [] }, ...values,
});

function collect(repository: object, names = ["NaskenAI/demo"]) {
  fakeGitHub((path) => {
    if (path === "/user/7") return { id: 7, node_id: "U_7", login: "renamed" };
    if (path.endsWith("/access_tokens")) return { token: "t" };
    if (path === "/repos/NaskenAI/private/installation") return undefined;
    if (path.endsWith("/installation")) return { id: 9 };
    if (path === "/graphql") return { data: { repository: { defaultBranchRef: { name: "main" }, refs: page([]), pullRequests: page([]), ...repository } } };
  });
  return collectActivity({ github_user_id: 7, repositories: names, ...week }, signal());
}

describe("collecting", () => {
  it("lists each commit once, inside the week, first line only", async () => {
    const { activity, login } = await collect({
      refs: page([
        branch("feature", [commit("aaa", "2026-12-15T00:00:00Z", "Title\n\nBody"), commit("bbb", "2026-12-20T18:30:00Z")]),
        branch("main", [commit("aaa", "2026-12-15T00:00:00Z", "Title\n\nBody")]),
      ]),
    });
    expect(login).toBe("renamed");
    expect(activity.repositories[0].commits).toEqual([
      { id: "aaa", message: "Title", branch: "main", date: "2026-12-15T00:00:00Z", url: "https://github.com/NaskenAI/demo/commit/aaa" },
    ]);
    expect(JSON.stringify(activity)).not.toContain("Body");
  });

  it("matches pull requests and reviews by account number", async () => {
    const review = (databaseId: number, submittedAt: string) => ({ state: "APPROVED", submittedAt, author: { databaseId } });
    const { activity } = await collect({
      pullRequests: page([
        pull(1, { createdAt: "2026-12-14T00:00:00Z", mergedAt: "2026-12-16T00:00:00Z", closedAt: "2026-12-16T00:00:00Z", state: "MERGED" }),
        pull(2, { closedAt: "2026-12-16T00:00:00Z", state: "CLOSED" }),
        pull(3, {}),
        pull(4, { author: { databaseId: 8 }, createdAt: "2026-12-14T00:00:00Z", reviews: { nodes: [review(7, "2026-12-16T00:00:00Z"), review(9, "2026-12-16T00:00:00Z"), review(7, "2026-12-01T00:00:00Z")] } }),
      ]),
    });
    const [{ pulls, reviews }] = activity.repositories;
    expect(pulls.map(({ number, events }) => [number, events])).toEqual([[1, ["opened", "merged"]], [2, ["closed"]]]);
    expect(reviews).toEqual([{ number: 4, title: "PR 4", state: "APPROVED", date: "2026-12-16T00:00:00Z", url: "https://github.com/NaskenAI/demo/pull/4" }]);
  });

  it("adds pull requests they merged, and says when someone else merged theirs", async () => {
    const merged = { mergedAt: "2026-12-16T00:00:00Z", closedAt: "2026-12-16T00:00:00Z", state: "MERGED" };
    const { activity, details } = await collect({
      pullRequests: page([
        pull(1, { ...merged, mergedBy: { databaseId: 8 } }),
        pull(2, { ...merged, mergedBy: { databaseId: 7 } }),
        pull(3, { ...merged, author: { databaseId: 8 }, mergedBy: { databaseId: 7 } }),
        pull(4, { ...merged, author: { databaseId: 8 }, mergedBy: { databaseId: 9 } }),
        pull(5, { ...merged, author: { databaseId: 8 }, mergedBy: { databaseId: 7 }, mergedAt: "2026-12-01T00:00:00Z" }),
      ]),
    });
    const [{ pulls, merges }] = activity.repositories;
    expect(pulls.map(({ number, merged_by_other }) => [number, merged_by_other])).toEqual([[1, true], [2, undefined]]);
    expect(merges).toEqual([{ number: 3, title: "PR 3", date: "2026-12-16T00:00:00Z", url: "https://github.com/NaskenAI/demo/pull/3" }]);
    const { items, sources } = summaryItems(activity, details);
    expect(items).toContainEqual(expect.objectContaining({ id: "NaskenAI/demo#1", merged_by: "someone else" }));
    expect(items).toContainEqual({ id: "NaskenAI/demo#3", kind: "merged someone else's pull request", title: "PR 3" });
    expect(sources.get("NaskenAI/demo#3")).toEqual({ label: "#3", url: merges![0].url });
  });

  it("says what was left out", async () => {
    const many = Array.from({ length: 100 }, (_, index) => `${index}`);
    const branches = ["a", "b", "c", "d"].map((name) => branch(name, many.map((id) => commit(name + id, "2026-12-15T00:00:00Z")), name === "a"));
    const { activity } = await collect({ refs: page(branches) }, ["NaskenAI/demo", "NaskenAI/private"]);
    expect(activity.repositories[0].commits).toHaveLength(300);
    expect(activity.cut).toEqual(["NaskenAI/demo: only the latest 100 commits on a", "NaskenAI/demo: 100 more commits not listed"]);
    expect(activity.repositories[1]).toMatchObject({ name: "NaskenAI/private", readable: false });
  });

  it("stops after a fixed number of pages", async () => {
    const { activity } = await collect({ refs: page([], true) });
    expect(activity.cut).toEqual(["NaskenAI/demo: only the first 200 branches were read"]);
  });

  it("fails rather than save half an answer", async () => {
    await expect(collect({}).then(() => {
      fakeGitHub((path) => path === "/graphql" ? { data: { repository: { refs: page([]) } }, errors: [{}] } : path === "/user/7" ? { id: 7 } : { token: "t", id: 9 });
      return collectActivity({ github_user_id: 7, repositories: ["a/b"], ...week }, signal());
    })).rejects.toThrow("could not be read");
  });
});

describe("reading a repository's pull requests", () => {
  const node = (number: number, values: object = {}) => ({
    number, title: `PR ${number}`, url: `https://github.com/NaskenAI/demo/pull/${number}`, state: "OPEN", isDraft: false,
    createdAt: "2026-12-01T00:00:00Z", mergedAt: null, closedAt: null, updatedAt: "2026-12-16T00:00:00Z", changedFiles: 2, additions: 5,
    deletions: 1, author: { login: "octo", databaseId: 7 }, mergedBy: null, reviews: { nodes: [] }, ...values,
  });
  /** Answers with these pages, one after another. */
  const read = async (pages: unknown[]) => {
    const asked: { query: string; variables: object }[] = [];
    fakeGitHub((path, init) => {
      if (path.endsWith("/access_tokens")) return { token: "t" };
      if (path === "/repos/NaskenAI/private/installation") return undefined;
      if (path.endsWith("/installation")) return { id: 9 };
      asked.push(JSON.parse(String(init.body)));
      return pages[asked.length - 1];
    });
    return { asked, pulls: await readPullRequests(pages.length ? "NaskenAI/demo" : "NaskenAI/private", "2026-12-10T00:00:00Z", signal()) };
  };
  const answer = (nodes: unknown[], more = false) => ({ data: { repository: { pullRequests: page(nodes, more) } } });

  it("stops at the first one that has not changed since", async () => {
    const old = { updatedAt: "2026-12-09T00:00:00Z" };
    const { pulls, asked } = await read([answer([node(3), node(2)], true), answer([node(1), node(9, old)], true), answer([])]);
    expect(pulls?.map(({ number }) => number)).toEqual([3, 2, 1]);
    expect(asked.map(({ variables }) => variables)).toEqual([
      { owner: "NaskenAI", name: "demo" }, { owner: "NaskenAI", name: "demo", after: "next" },
    ]);
    // Details only.
    for (const field of ["body", "patch", "files{", "diffHunk", "comments"]) expect(asked[0].query).not.toContain(field);
  });

  it("keeps deleted accounts and leaves out reviews that are still being written", async () => {
    const review = (id: string, submittedAt: string | null) => ({ fullDatabaseId: id, state: "CHANGES_REQUESTED", submittedAt, author: null });
    const { pulls } = await read([answer([node(1, { state: "MERGED", mergedAt: "2026-12-16T00:00:00Z", reviews: { nodes: [review("9007199254740993", "2026-12-15T00:00:00Z"), review("2", null)] } })])]);
    expect(pulls).toMatchObject([{ state: "merged", merged_by_id: null, merged_by_login: "ghost" }]);
    expect(pulls![0].reviews).toEqual([
      // Longer than a JavaScript number can hold, so it stays text.
      { id: "9007199254740993", reviewer_id: null, reviewer_login: "ghost", state: "changes_requested", submitted_at: "2026-12-15T00:00:00Z" },
    ]);
  });

  it("says when the app has no access, and fails on half an answer", async () => {
    expect((await read([])).pulls).toBeNull();
    await expect(read([{ ...answer([node(1)]), errors: [{}] }])).rejects.toThrow("could not answer");
  });
});

describe("signing in to GitHub", () => {
  it("signs a short-lived token with the app's key", () => {
    const [header, body, signature] = appToken(1000).split(".");
    expect(JSON.parse(Buffer.from(body, "base64url").toString())).toEqual({ iat: 940, exp: 1300, iss: "123" });
    expect(verify("sha256", Buffer.from(`${header}.${body}`), createPublicKey(privateKey), Buffer.from(signature, "base64url"))).toBe(true);
  });

  it("sends a challenge, never the verifier, and cancels the person's token", async () => {
    const { url, state, verifier } = startConnection("https://app.example/my/github/callback");
    const sent = new URL(url);
    expect([sent.origin, sent.searchParams.get("state"), sent.searchParams.get("code_challenge_method")]).toEqual(["https://github.com", state, "S256"]);
    expect(url).not.toContain(verifier);
    const calls: string[] = [];
    fakeGitHub((path, init) => {
      calls.push(`${init.method ?? "GET"} ${path}`);
      return path === "/user" ? { id: 7, login: "octo", email: "hidden@example.com" } : { access_token: "secret" };
    });
    expect(await identify("code", verifier, "https://app.example/my/github/callback")).toEqual({ id: 7, login: "octo" });
    expect(calls).toEqual(["POST /login/oauth/access_token", "GET /user", "DELETE /applications/client/token"]);
  });

  it("is off until every value is set, and ignores a test address that is not local", () => {
    expect(isGitHubReady()).toBe(true);
    vi.stubEnv("GITHUB_TEST_URL", "https://evil.example");
    expect(startConnection("https://a.example").url).toMatch(/^https:\/\/github\.com\//);
    vi.stubEnv("GITHUB_APP_CLIENT_SECRET", "");
    expect(isGitHubReady()).toBe(false);
  });
});

describe("the summary", () => {
  const url = "https://github.com/NaskenAI/demo/pull/1";
  const activity = {
    cut: [],
    repositories: [{
      name: "NaskenAI/demo", readable: true, reviews: [],
      commits: [{ id: "abcdef1234567890", message: "Fix", branch: "main", date: "", url: "https://github.com/NaskenAI/demo/commit/abcdef1234567890" }],
      pulls: [{ number: 1, title: "One", state: "OPEN", events: ["opened"], url }],
    }],
  };
  it("sends trimmed words without the lines that name people", () => {
    const details = new Map([["abcdef1234567890", { text: `Fix\n\nCo-Authored-By: Someone <a@example.com>\n${"x".repeat(900)}`, size: "1 files, +1 -0" }]]);
    const sent = JSON.stringify(summaryItems(activity, details).items);
    expect(sent).not.toContain("Someone");
    expect(sent.length).toBeLessThan(900);
  });

  it("drops a bullet that cites nothing, or something that is not there", () => {
    const { sources } = summaryItems(activity, new Map());
    const bullets = [{ text: "Good", ids: ["abcdef1234", "NaskenAI/demo#1"] }, { text: "No source", ids: [] }, { text: "Made up", ids: ["abcdef1234", "zzz"] }];
    expect(checkSummary({ bullets }, sources)?.bullets).toEqual([
      { text: "Good", sources: [{ label: "abcdef1", url: activity.repositories[0].commits[0].url }, { label: "#1", url }] },
    ]);
    expect(checkSummary({ bullets: bullets.slice(1) }, sources)).toBeNull();
  });
});

it("reads a repository from a name or an address", () => {
  for (const text of ["NaskenAI/demo", " https://github.com/NaskenAI/demo/ ", "github.com/NaskenAI/demo.git", "https://www.github.com/NaskenAI/demo?tab=x"]) {
    expect(parseRepository(text)).toBe("NaskenAI/demo");
  }
  for (const text of ["demo", "a/b/c", "a/..", "https://example.com/a/b", ""]) expect(parseRepository(text)).toBeNull();
});

it("lets one file act as the server, used only where it has to be", () => {
  const using = (text: string) =>
    execFileSync("git", ["grep", "-l", "--untracked", text, "--", "app", "components", "lib", "proxy.ts"], { encoding: "utf8" }).trim().split("\n").sort();
  expect(using('role: "service_role"')).toEqual(["lib/database/api.ts", "lib/privileged.ts"]);
  expect(using("@/lib/privileged")).toEqual(["app/(employee)/my/github/callback/route.ts", "app/api/calendar/[token]/route.ts", "app/api/cron/emails/route.ts", "app/calendar/actions.ts", "lib/collect-activity.ts", "lib/github.ts", "lib/inbound-email.ts", "lib/private-files.ts", "lib/report-emails.ts", "lib/review-requests.ts", "lib/sync-reviews.ts", "lib/team-email.ts"]);
  expect(using("import { connect }")).toEqual(["lib/database/server.ts", "lib/privileged.ts"]);
});
