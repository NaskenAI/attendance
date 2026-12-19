import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { SyncedPull } from "@/lib/github";
import { beginPullRefresh, beginPullSync, recordDelivery, savePullRequests, stopPullSync } from "@/lib/privileged";
import { requestReviews } from "@/lib/review-requests";
import { pullReport, reviewReport, reviewSentence, type MyReviews, type ProjectPulls, type ProjectReviews, type ReviewOptions } from "@/lib/reviews";
import { addEmployeeRow, addProjectRow, createManager, giveAccess } from "../helpers/project-data";
import { apiClient, createAuthUser, createUserWithRole, db, sql, stack, uniqueEmail } from "../helpers/supabase";

type Sent = { from: string; to: string; reply_to: string; subject: string; text: string; html: string; tags: { name: string; value: string }[] };
type Coder = { id: string; email: string; profileId: string; githubId: number; api: ReturnType<typeof apiClient> };

const HOUR = 3_600_000;
const ago = (hours: number) => new Date(Date.now() - hours * HOUR).toISOString();
const realFetch = globalThis.fetch;
let sent: Sent[];
let answer: () => Response;
let lastNumber = Date.now();
let admin: ReturnType<typeof apiClient>;

beforeAll(async () => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", stack.API_URL);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", stack.PUBLISHABLE_KEY);
  vi.stubEnv("SUPABASE_SECRET_KEY", stack.SECRET_KEY);
  vi.stubEnv("RESEND_API_KEY", "test-key");
  // Nothing leaves this machine: calls to the email service are caught here.
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    if (!String(input).startsWith("https://api.resend.com")) return realFetch(input, init);
    const emails = JSON.parse(String(init?.body)) as Sent[];
    sent.push(...emails);
    return answer();
  });
  admin = apiClient(await createManager());
});
afterAll(() => db.end());

let projectId: string;
let repo: string;
let asha: Coder;
let ben: Coder;
let chitra: Coder;

async function addCoder(project: string, name: string, { connect = true } = {}): Promise<Coder> {
  const email = uniqueEmail(name.toLowerCase());
  const id = await addEmployeeRow(project, name, { email });
  const profileId = await createAuthUser(email);
  const githubId = ++lastNumber;
  if (connect) await sql("insert into public.github_accounts (employee_id, github_user_id, login) values ($1, $2, $3)", [id, githubId, `octo-${name.toLowerCase()}`]);
  return { id, email, profileId, githubId, api: apiClient(profileId) };
}

beforeEach(async () => {
  sent = [];
  answer = () => Response.json({ data: [{ id: "one" }, { id: "two" }, { id: "three" }] });
  // The daily limit is shared by every kind of email.
  await sql("delete from public.review_requests");
  await sql("delete from public.email_conversations");
  await sql("delete from public.email_log");
  await sql("update public.profiles set request_notified_at = null where request_notified_at is not null");
  projectId = await addProjectRow("Reviewed");
  repo = `NaskenAI/demo-${++lastNumber}`;
  await sql("insert into public.project_repositories (project_id, full_name) values ($1, $2)", [projectId, repo]);
  [asha, ben, chitra] = [await addCoder(projectId, "Asha"), await addCoder(projectId, "Ben"), await addCoder(projectId, "Chitra")];
});

const review = (by: Coder | { githubId: number }, state: string, submitted_at: string) => ({
  id: String(++lastNumber), reviewer_id: by.githubId, reviewer_login: `login-${by.githubId}`, state, submitted_at,
});
const pull = (number: number, author: Coder | { githubId: number }, values: Partial<SyncedPull> = {}): SyncedPull => ({
  number, title: `Change ${number}`, url: `https://github.com/${repo}/pull/${number}`, author_id: author.githubId, author_login: `login-${author.githubId}`,
  state: "open", draft: false, created_at: ago(5), merged_at: null, merged_by_id: null, merged_by_login: null, closed_at: null,
  files_changed: 12, additions: 240, deletions: 80, updated_at: ago(1), reviews: [], requested_reviewers: [], ...values,
});
const merged = (at: string, by: Coder | { githubId: number }) => ({
  state: "merged", merged_at: at, closed_at: at, merged_by_id: by.githubId, merged_by_login: `login-${by.githubId}`,
});

/** What a sync would save. */
async function sync(...pulls: SyncedPull[]) {
  const claim = await beginPullSync(repo, true);
  await savePullRequests(claim!.run, pulls);
}
const pullId = async (number: number) => (await sql<{ id: string }>("select id from public.pull_requests where repo = lower($1) and number = $2", [repo, number]))[0].id;
const ask = async (who: Pick<Coder, "profileId" | "api">, number: number, reviewers: { id: string }[], note = "") =>
  requestReviews(who.api, { profileId: who.profileId, pullRequestId: await pullId(number), reviewerIds: reviewers.map(({ id }) => id), note });
const numbers = async (period = "30-days") => (await admin.rpc("project_reviews", { p_project_id: projectId, p_period: period })).data as unknown as ProjectReviews;
const mine = async (who: Coder) => (await who.api.rpc("my_reviews")).data as unknown as MyReviews;

describe("syncing", () => {
  const contents = () =>
    sql("select p.*, v.* from public.pull_requests p left join public.pr_reviews v on v.pull_request_id = p.id where p.repo = lower($1) order by p.number, v.github_review_id", [repo]);

  it("changes nothing when the same is saved twice", async () => {
    const found = [pull(1, asha, { reviews: [review(ben, "approved", ago(2)), review(chitra, "commented", ago(3))] }), pull(2, ben)];
    await sync(...found);
    const before = await contents();
    expect(before).toHaveLength(3);
    await sync(...found);
    expect(await contents()).toEqual(before);
  });

  it("follows later changes, and ignores an older copy", async () => {
    const approval = review(ben, "approved", ago(2));
    await sync(pull(1, asha, { title: "New title", updated_at: ago(1), reviews: [approval] }));
    await sync(pull(1, asha, { title: "Old title", updated_at: ago(4), reviews: [{ ...approval, state: "dismissed" }] }));
    expect(await contents()).toMatchObject([{ title: "New title", state: "dismissed" }]);
  });

  it("takes the newer copy when a pull request is on two pages", async () => {
    await sync(pull(1, asha, { title: "Newer" }), pull(1, asha, { title: "Older", updated_at: ago(2) }));
    expect(await contents()).toMatchObject([{ title: "Newer" }]);
  });

  it("waits 15 minutes, runs once at a time, and starts 90 days back", async () => {
    const first = await beginPullSync(repo, false);
    expect(Date.now() - Date.parse(first!.since)).toBeCloseTo(90 * 24 * HOUR, -5);
    expect(await beginPullSync(repo, true)).toBeNull();
    await savePullRequests(first!.run, []);
    expect(await beginPullSync(repo, false)).toBeNull();

    await sql("update public.repository_syncs set started_at = now() - interval '16 minutes', synced_at = now() - interval '16 minutes' where repo = lower($1)", [repo]);
    const second = await beginPullSync(repo, false);
    expect(Date.now() - Date.parse(second!.since)).toBeCloseTo(21 * 60_000, -4);
    // A failure keeps how far the last good one got.
    await stopPullSync(second!.run, "failed");
    expect(await sql("select status, synced_at > now() - interval '17 minutes' as kept from public.repository_syncs where repo = lower($1)", [repo])).toEqual([{ status: "failed", kept: true }]);
    // Someone opening the request page does not repeat a failure by themselves.
    expect(await beginPullRefresh(repo, false)).toBeNull();
    // An attempt that was replaced cannot save any more.
    await savePullRequests(first!.run, [pull(9, asha)]);
    expect(await contents()).toEqual([]);
  });
});

describe("reading GitHub sooner", () => {
  const finish = async (claim: { run: string } | null) => savePullRequests(claim!.run, []);
  const age = (column: "started_at" | "refreshed_at", time: string) =>
    sql(`update public.repository_syncs set ${column} = now() - $2::interval where repo = lower($1)`, [repo, time]);

  it("lets the Refresh button work once in 10 minutes for each repository", async () => {
    // A sync the app started itself does not use it up.
    await finish(await beginPullSync(repo, false));
    await finish(await beginPullRefresh(repo, true));
    expect(await beginPullRefresh(repo, true)).toBeNull();
    await age("refreshed_at", "9 minutes");
    expect(await beginPullRefresh(repo, true)).toBeNull();
    await age("refreshed_at", "11 minutes");
    const running = await beginPullRefresh(repo, true);
    expect(running).not.toBeNull();
    await age("refreshed_at", "11 minutes");
    expect(await beginPullRefresh(repo, true)).toBeNull(); // One is still running.
    await finish(running);
    expect(await beginPullRefresh(`${repo}-other`, true)).not.toBeNull();
  });

  it("reads again when someone opens the request page, also minutes after the last time", async () => {
    await finish(await beginPullSync(repo, false));
    expect(await beginPullRefresh(repo, false)).toBeNull();
    await age("started_at", "31 seconds");
    expect(await beginPullSync(repo, false)).toBeNull();
    await finish(await beginPullRefresh(repo, false));
    // That does not use up the button.
    expect(await beginPullRefresh(repo, true)).not.toBeNull();
  });
});

describe("the pull request list", () => {
  const outsider = { githubId: 5 };
  const list = async (period = "30-days", api = admin) =>
    (await api.rpc("project_pull_requests", { p_project_id: projectId, p_period: period })).data as unknown as ProjectPulls;

  beforeEach(() =>
    sync(
      pull(1, asha, {
        created_at: ago(50), ...merged(ago(10), ben), updated_at: ago(9),
        reviews: [review(ben, "changes_requested", ago(40)), review(ben, "approved", ago(20)), review(ben, "commented", ago(15)), review(asha, "commented", ago(14)), review(chitra, "commented", ago(12))],
      }),
      pull(2, outsider, { created_at: ago(30), ...merged(ago(20), outsider), updated_at: ago(20) }),
      pull(3, ben, { state: "closed", closed_at: ago(5), updated_at: ago(5) }),
      pull(4, asha, { updated_at: ago(2) }),
      // Opened and merged before the period, and reviewed in it.
      pull(5, chitra, { created_at: ago(24 * 60), ...merged(ago(24 * 40), chitra), updated_at: ago(24 * 40), reviews: [review(asha, "approved", ago(3))] }),
      pull(6, chitra, { created_at: ago(24 * 60), ...merged(ago(24 * 40), chitra), updated_at: ago(24 * 40) }),
    ),
  );

  it("has what happened in the period, newest first, with names where GitHub is connected", async () => {
    await ask(asha, 4, [ben]);
    const { pulls } = pullReport(await list());
    expect(pulls.map(({ number }) => number)).toEqual([4, 5, 3, 1, 2]);
    expect(pulls[0].requests).toMatchObject([{ who: { name: "Ben" }, email_status: "sent" }]);
    const [, , , first, second] = pulls;
    expect(first).toMatchObject({ author: { name: "Asha" }, state: "merged", merger: { name: "Ben" } });
    // Each reviewer's latest decision, and not the author's own comments.
    expect(first.reviews.map(({ who, state }) => [who.name, state])).toEqual([["Ben", "approved"], ["Chitra", "commented"]]);
    expect(second).toMatchObject({ author: { name: "login-5", outside: true }, merger: { name: "login-5" } });
    expect((await list("all")).pulls).toHaveLength(6);
  });

  it("can be narrowed to a person, as author, reviewer or merger, and to a state", async () => {
    const data = await list();
    const numbersFor = (filter: Parameters<typeof pullReport>[1]) => pullReport(data, filter).pulls.map(({ number }) => number);
    expect(numbersFor({ person: ben.id })).toEqual([3, 1]);
    expect(numbersFor({ person: asha.id })).toEqual([4, 5, 1]);
    expect(numbersFor({ person: "github-5" })).toEqual([2]);
    expect(numbersFor({ state: "open" })).toEqual([4]);
    expect(numbersFor({ person: ben.id, state: "merged" })).toEqual([1]);
    expect(pullReport(data).people.map(({ name }) => name)).toEqual(["Asha", "Ben", "Chitra", "login-5"]);
  });

  it("counts who merged whose in the period, whatever the filter", async () => {
    const { merges } = pullReport(await list(), { state: "open" });
    expect([...merges.counts]).toEqual([[`${asha.id} ${ben.id}`, 1], ["github-5 github-5", 1]]);
    // The same merges as the older list of who merged.
    expect((await numbers()).merged).toBe(2);
  });

  it("is for anyone who can view the project, and nobody else", async () => {
    const viewer = await createUserWithRole("admin");
    await giveAccess(viewer, projectId, "view");
    expect((await list("30-days", apiClient(viewer))).pulls).toHaveLength(5);
    for (const api of [asha.api, apiClient(await createUserWithRole("admin"))]) expect(await list("30-days", api)).toBeNull();
  });

  it("is not cut off at 1,000", async () => {
    await sql(
      `insert into public.pull_requests (repo, number, title, url, author_id, author_login, state, draft, created_at, files_changed, additions, deletions, updated_at)
       select lower($1), n, 'x', 'https://github.com/x/y/pull/1', 1, 'x', 'open', false, now(), 1, 1, 1, now() from generate_series(100, 1299) n`, [repo]);
    expect((await list()).pulls).toHaveLength(1205);
  });
});

describe("asking for a review", () => {
  beforeEach(() => sync(pull(1, asha, { title: "Export <b>to</b>\nCSV" }), pull(2, ben), pull(3, asha, { ...merged(ago(1), asha) }), pull(4, asha)));

  it("emails each reviewer, with replies going to the requester", async () => {
    const result = await ask(asha, 1, [ben, chitra], "Please look at <script>");
    expect(result).toMatchObject({ repo, email: { sent: true } });
    expect(sent.map(({ to }) => to).sort()).toEqual([ben.email, chitra.email].sort());
    for (const email of sent) {
      expect(email).toMatchObject({
        from: '"Asha via Attendance" <team@updates.nasken.ai>',
        reply_to: asha.email,
        subject: `Review request: ${repo}#1 Export <b>to</b> CSV`,
      });
      expect(email.text).toContain("Asha asks you to review a pull request.");
      expect(email.text).toContain("12 files, 240 added, 80 removed");
      expect(email.text).toContain("Note from Asha:\n  Please look at <script>");
      expect(email.text).toContain(`Review on GitHub: https://github.com/${repo}/pull/1`);
      expect(email.html).toContain("Please look at &lt;script&gt;");
      expect(email.html).not.toMatch(/<script>|<b>to|email-settings/);
    }
    const saved = await sql("select * from public.review_requests order by resend_id");
    expect(saved).toMatchObject([
      { requester_id: asha.id, email_status: "sent", resend_id: "one", source: "app" },
      { requester_id: asha.id, email_status: "sent", resend_id: "two", source: "app" },
    ]);
    expect(JSON.stringify(saved)).not.toContain("Please look");
  });

  it("follows what became of the email", async () => {
    await ask(asha, 1, [ben]);
    await recordDelivery(sent[0].tags[0].value, { status: "bounced" });
    await recordDelivery(sent[0].tags[0].value, { status: "sent" });
    expect((await mine(asha)).requests[0].reviewers[0].email_status).toBe("bounced");
  });

  it("takes only their own open pull request, in their own project", async () => {
    expect(await ask(asha, 2, [chitra])).toBe("refused");
    expect(await ask(asha, 3, [ben])).toBe("refused");
    await sql("delete from public.project_repositories where project_id = $1", [projectId]);
    expect(await ask(asha, 1, [ben])).toBe("refused");
    expect(sent).toEqual([]);
  });

  it("takes one to three active teammates on their project, never themselves", async () => {
    const elsewhere = await addCoder(await addProjectRow("Elsewhere"), "Esha");
    const left = { id: await addEmployeeRow(projectId, "Left", { email: uniqueEmail("left"), archived: "2026-12-01T00:00:00Z" }) };
    const silent = { id: await addEmployeeRow(projectId, "Silent") };
    const more = [await addCoder(projectId, "Dev"), await addCoder(projectId, "Esha")];
    for (const reviewers of [[], [asha], [elsewhere], [left], [ben, asha], [ben, chitra, ...more]]) {
      expect(await ask(asha, 1, reviewers)).toBe("refused");
    }
    expect(await sql("select 1 from public.review_requests")).toEqual([]);
    // Someone without an email address can be asked: they see it in the app.
    expect(await ask(asha, 1, [ben, silent])).toMatchObject({ repo, email: { sent: true } });
    expect(sent.map(({ to }) => to)).toEqual([ben.email]);
    expect(await sql("select email_status from public.review_requests where reviewer_id = $1", [silent.id])).toEqual([{ email_status: "skipped" }]);
    const { data } = await asha.api.rpc("my_review_options");
    const { teammates, pulls } = data as unknown as ReviewOptions;
    expect(teammates.map(({ name, has_email }) => [name, has_email])).toEqual([["Ben", true], ["Chitra", true], ["Dev", true], ["Esha", true], ["Silent", false]]);
    expect(pulls.map(({ number }) => number).sort()).toEqual([1, 4]);
  });

  it("is refused for someone without a GitHub account, an admin, and someone who left", async () => {
    const unknown = await addCoder(projectId, "Unknown", { connect: false });
    expect(await ask(unknown, 1, [ben])).toBe("refused");
    const manager = await createManager();
    expect(await ask({ profileId: manager, api: apiClient(manager) }, 1, [ben])).toBe("refused");
    await sql("update public.employees set status = 'archived' where id = $1", [asha.id]);
    expect(await ask(asha, 1, [ben])).toBe("refused");
  });

  it("asks one person about one pull request once in 24 hours", async () => {
    await ask(asha, 1, [ben]);
    expect(await ask(asha, 1, [ben, chitra])).toEqual({ problem: "asked", names: ["Ben"] });
    expect(await ask(asha, 4, [ben])).toMatchObject({ repo });
    await sql("update public.review_requests set requested_at = now() - interval '25 hours'");
    expect(await ask(asha, 1, [ben])).toMatchObject({ repo });
  });

  it("sends ten requests for each employee a day", async () => {
    const add = (count: number, who: Coder) =>
      sql(
        `insert into public.review_requests (project_id, pull_request_id, requester_id, reviewer_id, requested_at)
         select $1, $2, $3, $4, now() from generate_series(1, $5::integer)`,
        [projectId, pullIds[4], who.id, chitra.id, count],
      );
    const pullIds = { 4: await pullId(4) };
    await add(9, asha);
    expect(await ask(asha, 1, [ben, chitra])).toEqual({ problem: "requests", left: 1 });
    expect(await ask(asha, 1, [ben])).toMatchObject({ repo });
    expect(await ask(asha, 1, [chitra])).toEqual({ problem: "requests", left: 0 });
    expect(await ask(ben, 2, [asha])).toMatchObject({ repo });
  });

  it("counts towards the emails the whole site can send in a day, and a refused email does not", async () => {
    const left = async () => (await asha.api.rpc("emails_left_today")).data;
    expect(await left()).toBe(90);
    await ask(asha, 1, [ben, chitra]);
    expect(await left()).toBe(88);
    answer = () => new Response("{}", { status: 422 });
    // The request stands, in the app only.
    expect(await ask(asha, 4, [ben])).toMatchObject({ email: { sent: false, certain: true } });
    expect(await left()).toBe(88);
    expect((await mine(ben)).waiting.map(({ number }) => number)).toEqual([1, 4]);
    expect(await sql("select email_status from public.review_requests where pull_request_id = $1", [await pullId(4)])).toEqual([{ email_status: "skipped" }]);

    await sql(
      `insert into public.review_requests (project_id, pull_request_id, requester_id, reviewer_id)
       select $1, $2, $3, $4 from generate_series(1, 87)`,
      [projectId, await pullId(1), chitra.id, asha.id],
    );
    // With one email left and two people to ask, nobody is emailed, but both are asked.
    expect(await ask(ben, 2, [asha, chitra])).toMatchObject({ email: { problem: "emails", left: 1 } });
    // Two went out first, and one the service refused.
    expect(sent).toHaveLength(3);
    expect((await mine(chitra)).waiting.map(({ number }) => number)).toEqual([1, 2]);
  });
});

describe("asking without email", () => {
  beforeEach(async () => {
    vi.stubEnv("RESEND_API_KEY", "");
    await sync(pull(1, asha), pull(2, asha, { state: "closed", closed_at: ago(1) }), pull(3, ben));
  });
  afterEach(() => {
    vi.stubEnv("RESEND_API_KEY", "test-key");
  });
  type Attention = { todo: { key: string; kind: string }[]; news: { key: string }[]; counts: { reviews: number } };

  it("makes the request at once, and the reviewer sees it in Reviews, under Needs you and in the bell, until they open it", async () => {
    // Ben has used the bell before, so anything after this is new to him.
    await ben.api.rpc("my_attention");
    await sql("update public.attention_settings set unread_since = now() - interval '1 minute' where profile_id = $1", [ben.profileId]);
    expect(await ask(asha, 1, [ben])).toMatchObject({ repo, email: "off" });
    expect(sent).toEqual([]);
    const [{ id }] = await sql<{ id: string }>("select id, email_status, source from public.review_requests");
    expect(await sql("select email_status, source from public.review_requests")).toEqual([{ email_status: "skipped", source: "app" }]);
    expect((await mine(ben)).waiting).toMatchObject([{ number: 1, from: "Asha", source: "app" }]);
    expect((await mine(asha)).requests[0].reviewers).toMatchObject([{ name: "Ben", email_status: "skipped", source: "app", state: null }]);

    const attention = (await ben.api.rpc("my_attention")).data as unknown as Attention;
    expect(attention.todo.filter(({ kind }) => kind === "review")).toHaveLength(1);
    expect(attention.news.map(({ key }) => key)).toContain(`review_request:${id}`);
    expect(attention.counts.reviews).toBe(1);
    expect((await ben.api.rpc("my_waiting_review_requests")).data).toEqual([{ id, url: `https://github.com/${repo}/pull/1` }]);
    expect((await ben.api.rpc("unread_items", { p_kind: "review_request", p_ids: [id] })).data).toEqual([id]);
    await ben.api.rpc("mark_read", { p_kind: "review_request", p_ids: [id] });
    expect((await ben.api.rpc("unread_items", { p_kind: "review_request", p_ids: [id] })).data).toEqual([]);
    // The requester's own request is never news to them, and nobody's emails were used.
    expect(((await asha.api.rpc("my_attention")).data as unknown as Attention).counts.reviews).toBe(0);
    expect((await asha.api.rpc("emails_left_today")).data).toBe(90);
  });

  it("can't ask someone on another project, themselves, or about a closed pull request or someone else's", async () => {
    const elsewhere = await addCoder(await addProjectRow("Elsewhere"), "Esha");
    expect(await ask(asha, 1, [elsewhere])).toBe("refused");
    expect(await ask(asha, 1, [asha])).toBe("refused");
    expect(await ask(asha, 2, [ben])).toBe("refused");
    expect(await ask(asha, 3, [chitra])).toBe("refused");
    expect(await sql("select 1 from public.review_requests")).toEqual([]);
  });

  it("uses its helpers only inside the database, where they still work", async () => {
    const helpers = ["private.still_waiting(public.review_requests)", "private.is_working(public.employees)"];
    expect(
      await sql(
        `select h as helper, has_function_privilege('authenticated', h, 'execute') as signed_in, has_function_privilege('anon', h, 'execute') as signed_out
         from unnest($1::text[]) h`,
        [helpers],
      ),
    ).toEqual(helpers.map((helper) => ({ helper, signed_in: false, signed_out: false })));
    // Called directly by a signed-in user, they are refused.
    const client = await db.connect();
    try {
      await client.query("begin");
      await client.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: asha.profileId, role: "authenticated" })]);
      await client.query("set local role authenticated");
      await expect(client.query("select private.is_working(e) from public.employees e limit 1")).rejects.toMatchObject({ code: "42501" });
    } finally {
      await client.query("rollback");
      client.release();
    }
    // Inside the functions that use them, review requests work as before.
    const { teammates } = (await asha.api.rpc("my_review_options")).data as unknown as ReviewOptions;
    expect(teammates.map(({ name }) => name)).toEqual(["Ben", "Chitra"]);
    expect(await ask(asha, 1, [ben])).toMatchObject({ repo, email: "off" });
    expect((await mine(ben)).waiting).toMatchObject([{ number: 1, from: "Asha" }]);
  });

  it("is never for someone whose last working day is over", async () => {
    await sql("update public.employees set left_on = current_date - 1 where id = $1", [ben.id]);
    expect(await ask(asha, 1, [ben])).toBe("refused");
    const { teammates } = (await asha.api.rpc("my_review_options")).data as unknown as ReviewOptions;
    expect(teammates.map(({ name }) => name)).toEqual(["Chitra"]);
  });
});

describe("reviewers asked on GitHub", () => {
  const asked = (...who: Coder[]) => ({ requested_reviewers: who.map(({ githubId }) => ({ id: githubId, login: `login-${githubId}` })) });
  const rows = () => sql("select reviewer_id, requester_id, source, email_status, cancelled_at is not null as cancelled from public.review_requests order by requested_at, reviewer_id");

  it("count as a request from the author, shown as asked on GitHub, until they are taken off there", async () => {
    await sync(pull(1, asha, { updated_at: ago(2), ...asked(ben, chitra) }));
    expect((await mine(ben)).waiting).toMatchObject([{ number: 1, from: "Asha", source: "github" }]);
    expect((await mine(asha)).requests[0].reviewers).toMatchObject([{ name: "Ben", source: "github" }, { name: "Chitra", source: "github" }]);
    expect(await rows()).toHaveLength(2);
    expect((await asha.api.rpc("emails_left_today")).data).toBe(90);

    // Saving the same again makes nothing new.
    await sync(pull(1, asha, { updated_at: ago(2), ...asked(ben, chitra) }));
    expect(await rows()).toHaveLength(2);

    await sync(pull(1, asha, { updated_at: ago(1), ...asked(chitra) }));
    expect((await mine(ben)).waiting).toEqual([]);
    expect((await mine(chitra)).waiting).toHaveLength(1);
    expect((await mine(asha)).requests[0].reviewers.map(({ name }) => name)).toEqual(["Chitra"]);

    // An older copy read late changes nothing.
    await sync(pull(1, asha, { updated_at: ago(3), ...asked(ben) }));
    expect((await mine(ben)).waiting).toEqual([]);
  });

  it("end when the pull request closes or merges, and a review ends one as before", async () => {
    await sync(pull(1, asha, { updated_at: ago(3), ...asked(ben) }), pull(2, ben, { updated_at: ago(3), ...asked(chitra) }));
    await sync(
      pull(1, asha, { updated_at: ago(1), ...merged(ago(1), asha), ...asked(ben) }),
      pull(2, ben, { updated_at: ago(1), reviews: [review(chitra, "approved", ago(-0.001))] }),
    );
    expect((await mine(ben)).waiting).toEqual([]);
    expect((await mine(chitra)).waiting).toEqual([]);
    // The reviewed one was answered, not taken back.
    expect(await sql("select cancelled_at is null as open from public.review_requests where reviewer_id = $1", [chitra.id])).toEqual([{ open: true }]);
    expect((await mine(ben)).requests[0].reviewers).toMatchObject([{ name: "Chitra", state: "approved" }]);
  });

  it("are only for active people on the project, from an author who is one too, and never teams", async () => {
    const stranger = { githubId: ++lastNumber };
    const elsewhere = await addCoder(await addProjectRow("Elsewhere"), "Esha");
    const left = await addCoder(projectId, "Lena");
    await sql("update public.employees set left_on = current_date - 1 where id = $1", [left.id]);
    await sync(
      pull(1, asha, { requested_reviewers: [stranger, elsewhere, left, ben].map(({ githubId }) => ({ id: githubId, login: "x" })) }),
      // Written by someone not linked to anyone here: there is nobody to be the requester.
      pull(2, stranger, asked(chitra)),
    );
    expect(await rows()).toMatchObject([{ reviewer_id: ben.id, requester_id: asha.id, source: "github", email_status: "skipped" }]);
  });

  it("never make a second request for someone asked both here and on GitHub", async () => {
    await sync(pull(1, asha, { updated_at: ago(3) }), pull(2, asha, { updated_at: ago(3), ...asked(chitra) }));
    await ask(asha, 1, [ben]);
    await sync(pull(1, asha, { updated_at: ago(1), ...asked(ben) }));
    expect(await rows()).toMatchObject([{ reviewer_id: chitra.id, source: "github" }, { reviewer_id: ben.id, source: "app" }]);
    expect(await ask(asha, 2, [chitra])).toEqual({ problem: "asked", names: ["Chitra"] });
    const { pulls } = (await asha.api.rpc("my_review_options")).data as unknown as ReviewOptions;
    expect(pulls.find(({ number }) => number === 2)?.on_github).toEqual([chitra.id]);
    expect((await mine(ben)).waiting).toHaveLength(1);
    expect((await mine(chitra)).waiting).toHaveLength(1);

    // Taken off on GitHub: a request made here stays.
    await sync(pull(1, asha, { updated_at: ago(0.5) }));
    expect((await mine(ben)).waiting).toMatchObject([{ source: "app" }]);
  });

  it("don't count towards the author's ten a day", async () => {
    const many = await Promise.all(Array.from({ length: 10 }, () => addCoder(projectId, "Many")));
    await sync(pull(1, asha, { requested_reviewers: many.map(({ githubId }) => ({ id: githubId, login: "x" })) }));
    expect((await asha.api.rpc("my_review_options")).data).toMatchObject({ requests_left: 10 });
  });
});

describe("an employee's own page", () => {
  it("lists what waits for them, oldest first, until they review or it closes", async () => {
    await sync(pull(1, asha), pull(2, ben));
    await ask(asha, 1, [chitra]);
    await ask(ben, 2, [chitra]);
    await sql("update public.review_requests set requested_at = now() - interval '30 hours' where requester_id = $1", [ben.id]);
    // Asked again: they have still waited since the first time.
    await ask(ben, 2, [chitra]);
    const { waiting } = await mine(chitra);
    expect(waiting.map(({ number, from }) => [number, from])).toEqual([[2, "Ben"], [1, "Asha"]]);
    expect(Date.now() - Date.parse(waiting[0].since)).toBeGreaterThan(29 * HOUR);

    await sync(pull(2, ben, { updated_at: ago(0), reviews: [review(chitra, "commented", ago(-0.001))] }), pull(1, asha, { updated_at: ago(0), state: "closed", closed_at: ago(0) }));
    expect((await mine(chitra)).waiting).toEqual([]);
  });

  it("shows each reviewer's answer since they were asked, and who merged it", async () => {
    const early = review(ben, "changes_requested", ago(4));
    await sync(pull(1, asha, { reviews: [early] }));
    await ask(asha, 1, [ben, chitra]);
    expect((await mine(asha)).requests[0].reviewers).toMatchObject([{ name: "Ben", state: null }, { name: "Chitra", state: null }]);

    await sql("update public.review_requests set requested_at = now() - interval '3 hours'");
    const later = [review(ben, "approved", ago(2)), review(ben, "commented", ago(1)), review(chitra, "commented", ago(1))];
    await sync(pull(1, asha, { ...merged(ago(0.5), ben), updated_at: ago(0.5), reviews: [early, ...later] }));
    const [request] = (await mine(asha)).requests;
    expect(request).toMatchObject({ state: "merged", merged_by: "Ben", reviewers: [{ name: "Ben", state: "approved" }, { name: "Chitra", state: "commented" }] });
    expect(await mine(asha)).toMatchObject({ given: 0, received: 4, merged: 1 });
    expect(await mine(ben)).toMatchObject({ given: 3, received: 0, merged: 0 });
  });
});

describe("the numbers for a project", () => {
  const outsider = { githubId: 5 };

  it("counts what happened in the period, by person", async () => {
    await sync(
      // Opened 50 hours ago, first reviewed after 10, merged after 40 by someone else.
      pull(1, asha, { created_at: ago(50), ...merged(ago(10), ben), reviews: [review(ben, "changes_requested", ago(40)), review(ben, "approved", ago(20)), review(asha, "commented", ago(45))] }),
      // First reviewed after 2, merged after 20 without an approval.
      pull(2, asha, { created_at: ago(30), ...merged(ago(10), asha), reviews: [review(chitra, "commented", ago(28)), review(outsider, "dismissed", ago(27))] }),
      // Approved only after it was merged.
      pull(3, outsider, { created_at: ago(30), ...merged(ago(20), ben), reviews: [review(chitra, "approved", ago(5))] }),
      // Before the period.
      pull(4, ben, { created_at: ago(24 * 60), ...merged(ago(24 * 40), ben), reviews: [review(asha, "approved", ago(24 * 41))] }),
    );
    const data = await numbers();
    expect(data).toMatchObject({ opened: 3, merged: 3 });
    expect(data.first_review_seconds! / 3600).toBeCloseTo(10, 1);
    expect(data.merge_seconds! / 3600).toBeCloseTo(20, 1);
    expect(reviewSentence({ period: "30-days", from: undefined, to: undefined }, data)).toBe(
      "In the last 30 days: 3 pull requests opened, 3 merged, a median of 10 hours to first review and 20 hours to merge.",
    );

    const { rows, grid, mergers } = reviewReport(data);
    expect(rows.map(({ name, outside, opened, merged: done, given, received }) => [name, outside, opened, done, given, received])).toEqual([
      ["Asha", false, 2, 2, 0, 4], // Their own comment is not a review.
      ["Ben", false, 0, 0, 2, 0],
      ["Chitra", false, 0, 0, 2, 0],
      ["login-5", true, 1, 1, 1, 1],
    ]);
    expect(rows[1]).toMatchObject({ approved: 1, changes_requested: 1, commented: 0 });
    expect(rows[3]).toMatchObject({ dismissed: 1, waiting: null });
    expect(grid.authors.map(({ name }) => name)).toEqual(["Asha", "login-5"]);
    expect(grid.counts.get(`${asha.id} ${ben.id}`)).toBe(2);
    expect(mergers.map(({ name, total, unapproved }) => [name, total, unapproved])).toEqual([["Asha", 1, 1], ["Ben", 2, 1]]);
  });

  it("measures the time from a request to that person's first review", async () => {
    await sync(pull(1, asha), pull(2, asha), pull(3, asha));
    for (const number of [1, 2, 3]) await ask(asha, number, [ben]);
    const requestedAt = async (number: number, hours: number) =>
      sql("update public.review_requests set requested_at = $2 where pull_request_id = $1", [await pullId(number), ago(hours)]);
    await requestedAt(1, 10);
    await requestedAt(2, 10);
    await sync(
      pull(1, asha, { updated_at: ago(0), reviews: [review(ben, "commented", ago(11)), review(ben, "commented", ago(8)), review(ben, "approved", ago(1))] }),
      pull(2, asha, { updated_at: ago(0), reviews: [review(ben, "approved", ago(4))] }),
    );
    const row = reviewReport(await numbers()).rows.find(({ name }) => name === "Ben")!;
    // 2 hours and 6 hours. The third is still waiting.
    expect(row.response_seconds! / 3600).toBeCloseTo(4, 1);
    expect(row.waiting).toBe(1);
  });

  it("lists open pull requests that have waited over two days, oldest first", async () => {
    await sync(
      pull(1, asha, { created_at: ago(50) }),
      pull(2, asha, { created_at: ago(90) }),
      pull(3, asha, { created_at: ago(40) }),
      pull(4, asha, { created_at: ago(90), draft: true }),
      pull(5, asha, { created_at: ago(90), reviews: [review(ben, "commented", ago(80))] }),
      pull(6, asha, { created_at: ago(90), reviews: [review(ben, "commented", ago(80))] }),
    );
    await ask(asha, 6, [ben]);
    await sql("update public.review_requests set requested_at = $1", [ago(60)]);
    expect((await numbers()).stale.map(({ number }) => number)).toEqual([2, 6, 1]);
  });
});

describe("who can read what", () => {
  beforeEach(async () => {
    await sync(pull(1, asha, { reviews: [review(ben, "approved", ago(1))] }), pull(2, ben, { reviews: [review(chitra, "approved", ago(1))] }));
    await ask(asha, 1, [ben]);
  });
  const count = async (api: typeof admin, table: "pull_requests" | "pr_reviews" | "review_requests") => (await api.from(table).select("id")).data?.length;

  it("shows employees their project's pull requests, and only their own reviews and requests", async () => {
    const elsewhere = await addCoder(await addProjectRow("Elsewhere"), "Esha");
    expect(await Promise.all([asha, ben, chitra, elsewhere].map(({ api }) => count(api, "pull_requests")))).toEqual([2, 2, 2, 0]);
    expect(await Promise.all([asha, ben, chitra, elsewhere].map(({ api }) => count(api, "pr_reviews")))).toEqual([1, 2, 1, 0]);
    expect(await Promise.all([asha, ben, chitra, elsewhere].map(({ api }) => count(api, "review_requests")))).toEqual([1, 1, 0, 0]);
  });

  it("shows a viewer the same numbers and grid as a manager, and nobody else", async () => {
    const viewer = await createUserWithRole("admin");
    await giveAccess(viewer, projectId, "view");
    for (const api of [asha.api, apiClient(await createUserWithRole("admin"))]) {
      expect((await api.rpc("project_reviews", { p_project_id: projectId, p_period: "30-days" })).data).toBeNull();
    }
    const managers = await numbers();
    expect(managers.pairs).toHaveLength(2);
    expect(managers.people.find(({ name }) => name === "Ben")).toMatchObject({ waiting: 1 });
    // The same with the tables' own rules, which decide what the function can count.
    expect((await apiClient(viewer).rpc("project_reviews", { p_project_id: projectId, p_period: "30-days" })).data).toEqual(managers);
  });

  it("lets only the server write", async () => {
    const id = await pullId(1);
    for (const api of [asha.api, admin]) {
      expect((await api.from("pull_requests").update({ title: "Forged" }).eq("id", id)).error?.code).toBe("42501");
      expect((await api.from("pull_requests").delete().eq("id", id)).error?.code).toBe("42501");
      const forged = { pull_request_id: id, github_review_id: 1, reviewer_id: 1, reviewer_login: "x", state: "approved", submitted_at: ago(1) };
      expect((await api.from("pr_reviews").insert(forged)).error?.code).toBe("42501");
      const request = { project_id: projectId, pull_request_id: id, requester_id: asha.id, reviewer_id: chitra.id };
      expect((await api.from("review_requests").insert(request)).error?.code).toBe("42501");
      expect((await api.rpc("email_review_requests", { p_profile_id: asha.profileId, p_request_ids: [] })).error?.code).toBe("42501");
      expect((await api.rpc("unclaim_review_emails", { p_request_ids: [] })).error?.code).toBe("42501");
      expect((await api.rpc("begin_pull_sync", { p_repo: repo, p_force: true })).error?.code).toBe("42501");
      expect((await api.rpc("begin_pull_refresh", { p_repo: repo, p_by_button: true })).error?.code).toBe("42501");
      expect((await api.rpc("save_pull_requests", { p_run: id, p_pulls: [] })).error?.code).toBe("42501");
    }
  });
});
