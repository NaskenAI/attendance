import "server-only";
import { createHash, createPrivateKey, randomBytes, sign } from "node:crypto";
import type { Activity, RepositoryActivity } from "@/lib/activity";
import { hasSecretKey } from "@/lib/privileged";

/** Where the app is installed. Repositories of anyone else need their own installation. */
const HOME = "NaskenAI";
const CALL_TIMEOUT_MS = 10_000;

const needed = [
  "GITHUB_APP_ID",
  "GITHUB_APP_PRIVATE_KEY",
  "GITHUB_APP_INSTALLATION_ID",
  "GITHUB_APP_CLIENT_ID",
  "GITHUB_APP_CLIENT_SECRET",
] as const;

/** Without every value the app works as before and says that GitHub isn't connected. */
export const isGitHubReady = () => hasSecretKey() && needed.every((name) => process.env[name]);

function setting(name: (typeof needed)[number]) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

/** Browser tests put a stand-in on this computer. Any other address is ignored. */
function address(real: string) {
  const test = process.env.GITHUB_TEST_URL;
  return test && new URL(test).hostname === "localhost" ? test : real;
}
const api = () => address("https://api.github.com");
const web = () => address("https://github.com");

class GitHubError extends Error {
  constructor(readonly status: number) {
    super(`GitHub answered ${status}`);
  }
}

async function call<T>(path: string, authorization: string, init: RequestInit = {}): Promise<T> {
  const timeout = AbortSignal.timeout(CALL_TIMEOUT_MS);
  const response = await fetch(`${api()}${path}`, {
    ...init,
    cache: "no-store",
    signal: init.signal ? AbortSignal.any([init.signal, timeout]) : timeout,
    headers: {
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "attendance-app",
      Authorization: authorization,
    },
  });
  if (!response.ok) throw new GitHubError(response.status);
  return response.status === 204 ? (undefined as T) : response.json();
}

// The app's own access --------------------------------------------------------

/** Proves to GitHub that this is the app. Valid for a few minutes. */
export function appToken(now = Math.floor(Date.now() / 1000)) {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  // A key pasted on one line has \n written out.
  const key = createPrivateKey(setting("GITHUB_APP_PRIVATE_KEY").replaceAll("\\n", "\n"));
  const body = `${encode({ alg: "RS256", typ: "JWT" })}.${encode({ iat: now - 60, exp: now + 300, iss: setting("GITHUB_APP_ID") })}`;
  return `${body}.${sign("sha256", Buffer.from(body), key).toString("base64url")}`;
}

/** Read-only tokens that last an hour. Each is used for one piece of work and never stored. */
function installationTokens(signal?: AbortSignal) {
  const tokens = new Map<string, Promise<string>>();
  return (installationId: number | string) => {
    const id = String(installationId);
    let token = tokens.get(id);
    if (!token) {
      token = call<{ token: string }>(`/app/installations/${encodeURIComponent(id)}/access_tokens`, `Bearer ${appToken()}`, {
        method: "POST",
        body: JSON.stringify({ permissions: { metadata: "read", contents: "read", pull_requests: "read" } }),
        signal,
      }).then((answer) => `Bearer ${answer.token}`);
      tokens.set(id, token);
    }
    return token;
  };
}

/** The app's installation on a repository, or null when it has none or the repository does not exist. */
async function installationOf(name: string, signal?: AbortSignal) {
  try {
    return (await call<{ id: number }>(`/repos/${name}/installation`, `Bearer ${appToken()}`, { signal })).id;
  } catch (error) {
    if (error instanceof GitHubError && error.status === 404) return null;
    throw error;
  }
}

export type RepositoryStatus = "readable" | "not-installed" | "not-found" | "unknown";

/** Whether the app can read each repository now. */
export async function checkRepositories(names: string[]) {
  const signal = AbortSignal.timeout(CALL_TIMEOUT_MS);
  const tokenFor = installationTokens(signal);
  const check = async (name: string): Promise<RepositoryStatus> => {
    try {
      const installation = await installationOf(name, signal);
      const token = await tokenFor(installation ?? setting("GITHUB_APP_INSTALLATION_ID"));
      await call(`/repos/${name}`, token, { signal });
      return installation ? "readable" : "not-installed";
    } catch (error) {
      return error instanceof GitHubError && error.status === 404 ? "not-found" : "unknown";
    }
  };
  return new Map(await Promise.all(names.map(async (name) => [name, await check(name)] as const)));
}

/** What to do about a repository the app cannot read, in plain words. */
export function repositoryAdvice(name: string, status: RepositoryStatus) {
  const owner = name.split("/")[0];
  const elsewhere = owner.toLowerCase() !== HOME.toLowerCase();
  if (status === "readable") return null;
  if (status === "unknown") return "GitHub could not be asked just now. Reload the page to try again.";
  const install = elsewhere
    ? `This repository belongs to ${owner}, not ${HOME}. An owner of ${owner} on GitHub has to install the app there and choose this repository.`
    : `An owner of ${HOME} on GitHub has to open the app's installation settings and add this repository.`;
  return status === "not-installed" ? install : `Check the spelling. GitHub gives the same answer for a private repository the app cannot see. If it exists: ${install}`;
}

// Who a person is --------------------------------------------------------------

export function startConnection(redirectUri: string) {
  const state = randomBytes(32).toString("base64url");
  const verifier = randomBytes(32).toString("base64url");
  const url = new URL(`${web()}/login/oauth/authorize`);
  url.search = new URLSearchParams({
    client_id: setting("GITHUB_APP_CLIENT_ID"),
    redirect_uri: redirectUri,
    state,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
    prompt: "select_account",
  }).toString();
  return { state, verifier, url: url.toString() };
}

/** Asks GitHub who approved the request. The person's token is used once, then cancelled. */
export async function identify(code: string, verifier: string, redirectUri: string) {
  const client_id = setting("GITHUB_APP_CLIENT_ID");
  const client_secret = setting("GITHUB_APP_CLIENT_SECRET");
  const response = await fetch(`${web()}/login/oauth/access_token`, {
    method: "POST",
    cache: "no-store",
    signal: AbortSignal.timeout(CALL_TIMEOUT_MS),
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({ client_id, client_secret, code, code_verifier: verifier, redirect_uri: redirectUri }),
  });
  // GitHub answers 200 with an error inside when the code is wrong.
  const { access_token } = (await response.json()) as { access_token?: string };
  if (!response.ok || !access_token) throw new Error("GitHub did not accept the code");
  try {
    const { id, login } = await call<{ id: number; login: string }>("/user", `Bearer ${access_token}`);
    return { id, login };
  } finally {
    const basic = Buffer.from(`${client_id}:${client_secret}`).toString("base64");
    await call(`/applications/${client_id}/token`, `Basic ${basic}`, {
      method: "DELETE",
      body: JSON.stringify({ access_token }),
    }).catch(() => console.error("GitHub token not cancelled. It expires within 8 hours."));
  }
}

// What a person did in a week ----------------------------------------------------

const PAGES = 4;
const LIMITS = { commits: 300, pulls: 100, reviews: 100, merges: 100 };
const kindNames = { commits: "commits", pulls: "pull requests", reviews: "reviews", merges: "merged pull requests" };

// Sizes only: nothing here returns code.
const query = `query($owner:String!,$name:String!,$from:GitTimestamp!,$until:GitTimestamp!,$person:ID!,$login:String!,
  $branches:Boolean!,$branchesAfter:String,$pulls:Boolean!,$pullsAfter:String){
  repository(owner:$owner,name:$name){
    defaultBranchRef{name}
    refs(refPrefix:"refs/heads/",first:50,after:$branchesAfter)@include(if:$branches){
      pageInfo{hasNextPage endCursor}
      nodes{name target{...on Commit{history(first:100,since:$from,until:$until,author:{id:$person}){
        pageInfo{hasNextPage}
        nodes{oid message committedDate additions deletions changedFilesIfAvailable}}}}}}
    pullRequests(first:50,after:$pullsAfter,orderBy:{field:UPDATED_AT,direction:DESC})@include(if:$pulls){
      pageInfo{hasNextPage endCursor}
      nodes{number title state updatedAt createdAt mergedAt closedAt bodyText author{...on User{databaseId}}
        files(first:30){nodes{path additions deletions}}
        mergedBy{...on User{databaseId}}
        reviews(first:20,author:$login){nodes{state submittedAt author{...on User{databaseId}}}}}}}}`;

type Page<T> = { pageInfo: { hasNextPage: boolean; endCursor: string }; nodes: T[] };
type CommitNode = {
  oid: string;
  message: string;
  committedDate: string;
  additions: number;
  deletions: number;
  changedFilesIfAvailable: number | null;
};
type PullNode = {
  number: number;
  title: string;
  state: string;
  updatedAt: string;
  createdAt: string;
  mergedAt: string | null;
  closedAt: string | null;
  bodyText: string;
  author: { databaseId?: number } | null;
  mergedBy: { databaseId?: number } | null;
  files: { nodes: { path: string; additions: number; deletions: number }[] } | null;
  reviews: { nodes: { state: string; submittedAt: string | null; author: { databaseId?: number } | null }[] } | null;
};
type Answer = {
  data?: {
    repository: {
      defaultBranchRef: { name: string } | null;
      refs?: Page<{ name: string; target: { history?: { pageInfo: { hasNextPage: boolean }; nodes: CommitNode[] } } }>;
      pullRequests?: Page<PullNode>;
    } | null;
  };
  errors?: unknown[];
};

/** What the AI summary may read beyond the snapshot. It is not stored. */
export type SummaryDetails = Map<string, { text: string; files?: string[]; size?: string }>;
type Person = { id: number; node_id: string; login: string };
type Week = { from: string; until: string };

async function readRepository(name: string, token: string, person: Person, week: Week, signal: AbortSignal) {
  const [owner, repository] = name.split("/");
  const [start, end] = [Date.parse(week.from), Date.parse(week.until)];
  const during = (time: string | null) => time !== null && Date.parse(time) >= start && Date.parse(time) < end;
  const found: RepositoryActivity = { name, readable: true, commits: [], pulls: [], reviews: [], merges: [] };
  const commits = new Map<string, RepositoryActivity["commits"][number]>();
  const details: SummaryDetails = new Map();
  const cut = new Set<string>();
  let [branches, pulls] = [true, true];
  let [branchesAfter, pullsAfter]: (string | undefined)[] = [];

  for (let page = 1; branches || pulls; page += 1) {
    if (page > PAGES) {
      if (branches) cut.add(`${name}: only the first ${PAGES * 50} branches were read`);
      if (pulls) cut.add(`${name}: only the ${PAGES * 50} most recently changed pull requests were read`);
      break;
    }
    const answer: Answer = await call<Answer>("/graphql", token, {
      method: "POST",
      signal,
      body: JSON.stringify({
        query,
        variables: {
          owner, name: repository, ...week, person: person.node_id, login: person.login,
          branches, branchesAfter, pulls, pullsAfter,
        },
      }),
    });
    const data = answer.data?.repository;
    // GitHub can send half an answer. Better no snapshot than one with gaps nobody knows about.
    if (!data || answer.errors?.length) throw new Error("GitHub could not answer the query");

    const isDefault = (branch: string) => branch === data.defaultBranchRef?.name;
    for (const branch of data.refs?.nodes ?? []) {
      const history = branch.target.history;
      if (!history) continue;
      if (history.pageInfo.hasNextPage) cut.add(`${name}: only the latest 100 commits on ${branch.name}`);
      for (const commit of history.nodes) {
        if (!during(commit.committedDate)) continue;
        // A commit is listed once. The main branch is named when it is there too.
        if (commits.has(commit.oid) && !isDefault(branch.name)) continue;
        commits.set(commit.oid, {
          id: commit.oid,
          message: commit.message.split("\n", 1)[0].slice(0, 300),
          branch: branch.name,
          date: commit.committedDate,
          url: `https://github.com/${name}/commit/${commit.oid}`,
        });
        details.set(commit.oid, {
          text: commit.message,
          size: `${commit.changedFilesIfAvailable ?? "?"} files, +${commit.additions} -${commit.deletions}`,
        });
      }
    }
    for (const pull of data.pullRequests?.nodes ?? []) {
      const base = { number: pull.number, title: pull.title.slice(0, 300), url: `https://github.com/${name}/pull/${pull.number}` };
      if (pull.author?.databaseId === person.id) {
        const events = [
          during(pull.createdAt) && "opened",
          during(pull.mergedAt) && "merged",
          !pull.mergedAt && during(pull.closedAt) && "closed",
        ].filter((event) => event !== false);
        if (events.length === 0) continue;
        const byOther = during(pull.mergedAt) && pull.mergedBy && pull.mergedBy.databaseId !== person.id;
        found.pulls.push({ ...base, state: pull.state, events, ...(byOther && { merged_by_other: true }) });
        details.set(base.url, {
          text: pull.bodyText,
          files: (pull.files?.nodes ?? []).map((file) => `${file.path} +${file.additions} -${file.deletions}`),
        });
        continue;
      }
      if (pull.mergedBy?.databaseId === person.id && during(pull.mergedAt)) {
        found.merges!.push({ ...base, date: pull.mergedAt! });
      }
      for (const review of pull.reviews?.nodes ?? []) {
        if (review.author?.databaseId !== person.id || !during(review.submittedAt)) continue;
        found.reviews.push({ ...base, state: review.state, date: review.submittedAt! });
      }
    }

    if (data.refs) [branches, branchesAfter] = [data.refs.pageInfo.hasNextPage, data.refs.pageInfo.endCursor];
    if (data.pullRequests) {
      const { pageInfo, nodes } = data.pullRequests;
      // Newest change first, so the rest has not changed since the week began.
      const older = nodes.some(({ updatedAt }) => Date.parse(updatedAt) < start);
      [pulls, pullsAfter] = [pageInfo.hasNextPage && !older, pageInfo.endCursor];
    }
  }
  found.commits = [...commits.values()].sort((a, b) => b.date.localeCompare(a.date));
  return { found, details, cut };
}

/** Everything one person did in some repositories in a week, matched by account number. */
export async function collectActivity(
  { github_user_id, repositories, from, until }: { github_user_id: number; repositories: string[] } & Week,
  signal: AbortSignal,
) {
  const tokenFor = installationTokens(signal);
  const home = await tokenFor(setting("GITHUB_APP_INSTALLATION_ID"));
  // Asked by number, so a changed username is picked up here.
  const person = await call<Person>(`/user/${github_user_id}`, home, { signal });
  const week = { from: new Date(from).toISOString(), until: new Date(until).toISOString() };

  const results = await Promise.all(
    repositories.map(async (name) => {
      try {
        const installation = await installationOf(name, signal);
        return installation && (await readRepository(name, await tokenFor(installation), person, week, signal));
      } catch (error) {
        console.error("Repository not read:", error instanceof GitHubError ? error.message : "no usable answer");
        return "failed";
      }
    }),
  );
  // A repository the app has no access to is named in the snapshot. Anything else is worth another try.
  if (results.includes("failed")) throw new Error("Some repositories could not be read");

  const activity: Activity = { repositories: [], cut: [] };
  const details: SummaryDetails = new Map();
  const seen = new Set<string>();
  const left = { ...LIMITS };
  for (const [index, result] of results.entries()) {
    const name = repositories[index];
    if (!result || result === "failed") {
      activity.repositories.push({ name, readable: false, commits: [], pulls: [], reviews: [] });
      continue;
    }
    // A copy of a repository has the same commits.
    const commits = result.found.commits.filter(({ id }) => !seen.has(id) && seen.add(id));
    const lists = { ...result.found, commits };
    activity.cut.push(...result.cut);
    for (const kind of ["commits", "pulls", "reviews", "merges"] as const) {
      const list = lists[kind] ?? [];
      const dropped = list.length - left[kind];
      if (dropped > 0) activity.cut.push(`${name}: ${dropped} more ${kindNames[kind]} not listed`);
      (lists[kind] as unknown[]) = list.slice(0, left[kind]);
      left[kind] -= Math.min(list.length, left[kind]);
    }
    activity.repositories.push(lists);
    for (const [key, value] of result.details) details.set(key, value);
  }
  return { login: person.login, activity, details };
}

// A repository's pull requests and reviews -------------------------------------------

// Titles, sizes, people and times: nothing here returns code or what a review says.
const pullsQuery = `query($owner:String!,$name:String!,$after:String){
  repository(owner:$owner,name:$name){
    pullRequests(first:50,after:$after,orderBy:{field:UPDATED_AT,direction:DESC}){
      pageInfo{hasNextPage endCursor}
      nodes{number title url state isDraft createdAt mergedAt closedAt updatedAt changedFiles additions deletions
        author{login ...on User{databaseId} ...on Bot{databaseId}}
        mergedBy{login ...on User{databaseId} ...on Bot{databaseId}}
        reviews(last:100){nodes{fullDatabaseId state submittedAt author{login ...on User{databaseId} ...on Bot{databaseId}}}}
        reviewRequests(first:100){nodes{requestedReviewer{__typename ...on User{databaseId login}}}}}}}}`;

/** Null when the account was deleted. */
type Actor = { login: string; databaseId?: number } | null;
type SyncNode = {
  number: number;
  title: string;
  url: string;
  state: string;
  isDraft: boolean;
  createdAt: string;
  mergedAt: string | null;
  closedAt: string | null;
  updatedAt: string;
  changedFiles: number;
  additions: number;
  deletions: number;
  author: Actor;
  mergedBy: Actor;
  reviews: { nodes: { fullDatabaseId: string; state: string; submittedAt: string | null; author: Actor }[] } | null;
  /** People and teams asked to review. Teams are left out. */
  reviewRequests: { nodes: { requestedReviewer: { __typename: string; databaseId?: number; login?: string } | null }[] } | null;
};

const loginOf = (actor: Actor) => actor?.login ?? "ghost";

/** The columns of public.pull_requests, each with its reviews. */
const asRow = (pull: SyncNode) => ({
  number: pull.number,
  title: pull.title,
  url: pull.url,
  author_id: pull.author?.databaseId ?? null,
  author_login: loginOf(pull.author),
  state: pull.state.toLowerCase(),
  draft: pull.isDraft,
  created_at: pull.createdAt,
  merged_at: pull.mergedAt,
  merged_by_id: pull.mergedBy?.databaseId ?? null,
  merged_by_login: pull.mergedAt ? loginOf(pull.mergedBy) : null,
  closed_at: pull.closedAt,
  files_changed: pull.changedFiles,
  additions: pull.additions,
  deletions: pull.deletions,
  updated_at: pull.updatedAt,
  reviews: (pull.reviews?.nodes ?? [])
    // One that is still being written has no time yet.
    .filter(({ submittedAt }) => submittedAt !== null)
    .map(({ fullDatabaseId, state, submittedAt, author }) => ({
      id: fullDatabaseId,
      reviewer_id: author?.databaseId ?? null,
      reviewer_login: loginOf(author),
      state: state.toLowerCase(),
      submitted_at: submittedAt!,
    })),
  // People only: a team has no one person to wait for.
  requested_reviewers: (pull.reviewRequests?.nodes ?? []).flatMap(({ requestedReviewer: who }) =>
    who?.__typename === "User" && who.databaseId !== undefined ? [{ id: who.databaseId, login: who.login ?? "ghost" }] : [],
  ),
});
export type SyncedPull = ReturnType<typeof asRow>;

/** Pull requests that changed since then, or null when the app has no access to the repository. */
export async function readPullRequests(name: string, since: string, signal: AbortSignal) {
  const installation = await installationOf(name, signal);
  if (!installation) return null;
  const token = await installationTokens(signal)(installation);
  const [owner, repository] = name.split("/");
  const start = Date.parse(since);
  const pulls: SyncedPull[] = [];
  let after: string | undefined;
  for (;;) {
    const answer = await call<{ data?: { repository: { pullRequests: Page<SyncNode> } | null }; errors?: unknown[] }>("/graphql", token, {
      method: "POST",
      signal,
      body: JSON.stringify({ query: pullsQuery, variables: { owner, name: repository, after } }),
    });
    const page = answer.data?.repository?.pullRequests;
    if (!page || answer.errors?.length) throw new Error("GitHub could not answer the query");
    const changed = page.nodes.filter(({ updatedAt }) => Date.parse(updatedAt) >= start);
    pulls.push(...changed.map(asRow));
    // Newest change first, so after an older one there is nothing left to read.
    if (changed.length < page.nodes.length || !page.pageInfo.hasNextPage) return pulls;
    after = page.pageInfo.endCursor;
  }
}
