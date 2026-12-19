import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/cron/emails/route";
import { addDays } from "@/lib/dates";
import { announceSubmission, sendReportEmails } from "@/lib/report-emails";
import { addEmployeeRow, addProjectRow, createManager } from "../helpers/project-data";
import { apiClient, createAuthUser, createUserWithRole, db, sql, stack, uniqueEmail } from "../helpers/supabase";

const url = "https://attendance.example.com";
const waiting: Promise<unknown>[] = [];
vi.mock("next/headers", () => ({ headers: async () => new Headers({ origin: "https://attendance.example.com" }) }));
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  after: (work: () => Promise<unknown>) => void waiting.push(work()),
}));

type Sent = { to: string; subject: string; text: string; html: string; key: string };
const realFetch = globalThis.fetch;
let sent: Sent[];
/** What the pretend email service does with a message. */
let answer: (email: Sent) => Response;
const ok = () => Response.json({ id: "resend-1" });

let adminId: string;
let adminEmail: string;
let week: string; // The newest week that is overdue when reports are due on Sunday.

const emailOf = async (id: string) => (await sql<{ email: string }>("select email from public.profiles where id = $1", [id]))[0].email;
const choose = (id: string, digests: boolean, submissions = false) =>
  sql(
    `insert into public.email_settings values ($1, $2, $3)
     on conflict (profile_id) do update set digests = excluded.digests, submissions = excluded.submissions`,
    [id, digests, submissions],
  );

beforeAll(async () => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", stack.API_URL);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", stack.PUBLISHABLE_KEY);
  vi.stubEnv("SUPABASE_SECRET_KEY", stack.SECRET_KEY);
  // Nothing leaves this machine: calls to the email service are caught here.
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input) !== "https://api.resend.com/emails") return realFetch(input, init);
    const email = { ...JSON.parse(String(init?.body)), key: new Headers(init?.headers).get("Idempotency-Key") };
    sent.push(email);
    return answer(email);
  });
  [{ week }] = await sql<{ week: string }>("select (date_trunc('week', now() at time zone 'Asia/Kolkata')::date - 14)::text as week");
});
afterAll(() => db.end());

beforeEach(async () => {
  vi.stubEnv("RESEND_API_KEY", "test-key");
  vi.stubEnv("EMAIL_FROM", "Attendance <attendance@example.com>");
  vi.stubEnv("CRON_SECRET", "a-long-test-secret");
  sent = [];
  answer = ok;
  // Projects and admins left by other tests take no part.
  await sql("delete from public.email_log");
  // These count towards the same daily limit.
  await sql("delete from public.email_conversations");
  await sql("delete from public.review_requests");
  await sql("update public.profiles set request_notified_at = null where request_notified_at is not null");
  await sql("update public.projects set weekly_reports = false where weekly_reports");
  await sql(`insert into public.email_settings select id, false, false from public.profiles where role in ('admin', 'super_admin')
             on conflict (profile_id) do update set digests = false, submissions = false`);
  adminId = await createManager();
  adminEmail = await emailOf(adminId);
});

type Options = { timezone?: string; share?: boolean; remind?: boolean; dueDay?: number };
async function addProject({ timezone, share = false, remind = false, dueDay = 7 }: Options = {}) {
  const id = await addProjectRow("Email project", { timezone });
  await sql(
    `update public.projects set reports_from = '2020-01-01', report_due_weekday = $2, share_reports = $3, remind_day_before = $4 where id = $1`,
    [id, dueDay, share, remind],
  );
  return id;
}
async function addPerson(projectId: string, name = "Writer Example", start = "2026-01-05") {
  const email = uniqueEmail("emails");
  const id = await addEmployeeRow(projectId, name, { email, start });
  const profileId = await createAuthUser(email);
  const api = apiClient(profileId);
  const write = async (submit = true, when = week, done = `Work by ${name}`) =>
    (await api.rpc("save_my_report", { p_week_start: when, p_done: done, p_next_steps: "", p_blockers: "", p_submit: submit })).data!;
  return { id, email, profileId, api, write };
}
const recipients = () => sent.map(({ to }) => to).sort();
const log = () => sql("select kind, recipient, status, attempts, resend_id, error from public.email_log where status <> 'skipped' order by created_at, id");
/** The next day's run. A failed email is not tried again at once. */
const nextDay = () => sql("update public.email_log set started_at = started_at - interval '1 day'");

describe("a digest", () => {
  it("goes to admins only, with everyone's report", async () => {
    const projectId = await addProject();
    const asha = await addPerson(projectId, "Asha");
    await addPerson(projectId, "Ben");
    const reportId = await asha.write();
    await sql(
      `insert into public.report_activity (report_id, status, activity, summary, collected_at)
       values ($1, 'collected', '{}', '{"bullets": [{"text": "Added export", "sources": []}]}', now())`,
      [reportId],
    );
    expect(await sendReportEmails(url)).toEqual({ sent: 1, failed: 0 });
    expect(recipients()).toEqual([adminEmail]);
    expect(sent[0].text).toContain("Late (1):\n  - Asha\n\nMissing (1):\n  - Ben");
    expect(sent[0].text).toContain("Work by Asha");
    expect(sent[0].text).toContain("Added export");
    expect(sent[0].html).toContain(`${url}/reports/weekly/${reportId}`);
    expect(await log()).toEqual([{ kind: "digest", recipient: adminEmail, status: "sent", attempts: 1, resend_id: "resend-1", error: null }]);
  });

  it("goes to the project's active employees too when reports are shared, without GitHub", async () => {
    const projectId = await addProject({ share: true });
    const asha = await addPerson(projectId, "Asha");
    const ben = await addPerson(projectId, "Ben");
    const gone = await addPerson(projectId, "Gone");
    await addEmployeeRow(projectId, "No Email", { start: "2026-01-05" });
    await addPerson(await addProject(), "Elsewhere");
    await sql("update public.employees set status = 'archived' where id = $1", [gone.id]);
    const reportId = await asha.write();
    await sql(`insert into public.report_activity (report_id, status, activity, summary, collected_at)
               values ($1, 'collected', '{}', '{"bullets": [{"text": "Added export", "sources": []}]}', now())`, [reportId]);
    await sendReportEmails(url);
    // The admin also gets the other project's.
    expect(recipients()).toEqual([adminEmail, adminEmail, asha.email, ben.email].sort());
    const toBen = sent.find(({ to }) => to === ben.email)!;
    expect(toBen.text).toContain("Work by Asha");
    expect(toBen.text).not.toContain("Added export");
    expect(toBen.text).not.toContain("Elsewhere");
  });

  it("skips anyone who turned it off, and never goes twice to an admin who is also listed as an employee", async () => {
    const projectId = await addProject({ share: true });
    const asha = await addPerson(projectId, "Asha");
    const ben = await addPerson(projectId, "Ben");
    await choose(ben.profileId, false);
    await addEmployeeRow(projectId, "Admin Too", { email: adminEmail, start: "2026-01-05" });
    const quiet = await createManager();
    await choose(quiet, false);
    await sendReportEmails(url);
    expect(recipients()).toEqual([adminEmail, asha.email].sort());
  });

  it("never contains a draft or a reopened report", async () => {
    const projectId = await addProject();
    const asha = await addPerson(projectId, "Asha");
    const ben = await addPerson(projectId, "Ben");
    await asha.write(false, week, "Private draft");
    const reportId = await ben.write(true, week, "Being changed");
    expect((await apiClient(adminId).rpc("reopen_report", { p_report_id: reportId })).error).toBeNull();
    await sendReportEmails(url);
    expect(sent[0].text).toContain("Missing (2):\n  - Asha\n  - Ben (reopened)");
    expect(sent[0].text).not.toContain("Private draft");
    expect(sent[0].text).not.toContain("Being changed");
  });

  it("is not sent when reports are off, the project is archived, or nobody had to write", async () => {
    const off = await addProject();
    await addPerson(off);
    await sql("update public.projects set weekly_reports = false where id = $1", [off]);
    const archived = await addProject();
    await addPerson(archived);
    await sql("update public.projects set archived = true where id = $1", [archived]);
    await addPerson(await addProject(), "New", addDays(week, 7));
    expect(await sendReportEmails(url)).toEqual({ sent: 0, failed: 0 });
  });
});

describe("due times", () => {
  const queued = async (projectId: string, now: string) => {
    await sql("select public.queue_report_emails($1)", [now]);
    return (
      await sql<{ week: string }>("select distinct kind || ' ' || week_start as week from public.email_log where project_id = $1 order by 1", [projectId])
    ).map((row) => row.week);
  };

  it("follow each project's own clock, to the minute Monday ends", async () => {
    const india = await addProject({ timezone: "Asia/Kolkata", dueDay: 1 });
    const california = await addProject({ timezone: "America/Los_Angeles", dueDay: 1 });
    for (const id of [india, california]) await addPerson(id);
    const before = ["digest 2026-11-30"];
    const after = ["digest 2026-11-30", "digest 2026-12-07"];
    // The week of 7 December is due by the end of Monday 14 December.
    expect(await queued(india, "2026-12-14T18:29:59Z")).toEqual(before);
    expect(await queued(india, "2026-12-14T18:30:00Z")).toEqual(after);
    expect(await queued(california, "2026-12-15T07:59:59Z")).toEqual(before);
    expect(await queued(california, "2026-12-15T08:00:00Z")).toEqual(after);
  });

  it("send only the newest digest after a long gap, and none for an older moment", async () => {
    const id = await addProject({ dueDay: 1 });
    await addPerson(id);
    expect(await queued(id, "2026-12-16T03:30:00Z")).toEqual(["digest 2026-12-07"]);
    expect(await queued(id, "2026-12-09T03:30:00Z")).toEqual(["digest 2026-12-07"]);
  });

  it("decide the day before for reminders, on each project's calendar", async () => {
    const india = await addProject({ timezone: "Asia/Kolkata", dueDay: 1, remind: true });
    const california = await addProject({ timezone: "America/Los_Angeles", dueDay: 1, remind: true });
    for (const id of [india, california]) await addPerson(id);
    const sunday = "2026-12-13T03:30:00Z"; // Still Saturday in California.
    expect(await queued(india, "2026-12-12T03:30:00Z")).not.toContain("reminder 2026-12-07");
    expect(await queued(india, sunday)).toContain("reminder 2026-12-07");
    expect(await queued(california, sunday)).not.toContain("reminder 2026-12-07");
    expect(await queued(california, "2026-12-14T03:30:00Z")).toContain("reminder 2026-12-07");
  });
});

describe("a reminder", () => {
  /** Reports are due tomorrow on the project's calendar. */
  async function dueTomorrow(remind: boolean) {
    const [{ day, thisWeek }] = await sql<{ day: number; thisWeek: string }>(
      `select extract(isodow from now() at time zone 'Asia/Kolkata')::int as day,
              date_trunc('week', now() at time zone 'Asia/Kolkata')::date::text as "thisWeek"`,
    );
    const projectId = await addProject({ remind, dueDay: (day % 7) + 1 });
    // Due on a Monday, seen from Sunday: the week is this one, not last week.
    return { projectId, due: day === 7 ? thisWeek : addDays(thisWeek, -7) };
  }

  it("goes to anyone without a submitted report, and to nobody when it is off", async () => {
    await choose(adminId, false);
    const { projectId, due } = await dueTomorrow(true);
    const asha = await addPerson(projectId, "Asha");
    const ben = await addPerson(projectId, "Ben");
    const chen = await addPerson(projectId, "Chen");
    await asha.write(true, due);
    await ben.write(false, due);
    await choose(chen.profileId, false); // Turning off digests does not turn off reminders.
    await addPerson((await dueTomorrow(false)).projectId, "Not reminded");
    await sendReportEmails(url);
    expect(recipients()).toEqual([ben.email, chen.email].sort());
    expect(sent[0].subject).toMatch(/^Reminder: your weekly report for Email project is due /);
    expect(sent[0].text).toContain(`${url}/my/project/reports/${due}`);
  });

  it("is dropped if they submit before it leaves", async () => {
    await choose(adminId, false);
    const { projectId, due } = await dueTomorrow(true);
    const asha = await addPerson(projectId, "Asha");
    await sql("select public.queue_report_emails()");
    await asha.write(true, due);
    expect(await sendReportEmails(url)).toEqual({ sent: 0, failed: 0 });
    expect(await sql("select status from public.email_log where kind = 'reminder'")).toEqual([{ status: "skipped" }]);
  });
});

describe("an email for each submission", () => {
  const submitAndAnnounce = async (person: Awaited<ReturnType<typeof addPerson>>) => {
    const id = await person.write();
    await announceSubmission(id);
    await announceSubmission(id); // As if the request were repeated.
    await Promise.all(waiting.splice(0));
    return id;
  };

  it("goes once to the admins who asked, and again after a reopened report is submitted", async () => {
    await choose(adminId, true, true);
    const asha = await addPerson(await addProject({ share: true }), "Asha");
    await choose(asha.profileId, true, true); // Means nothing for an employee.
    const id = await submitAndAnnounce(asha);
    expect(recipients()).toEqual([adminEmail]);
    expect(sent[0].text).toContain(`${url}/reports/weekly/${id}`);
    expect(sent[0].text).not.toContain("Work by Asha");
    await apiClient(adminId).rpc("reopen_report", { p_report_id: id });
    await submitAndAnnounce(asha);
    expect(sent).toHaveLength(2);
  });

  it("is off unless asked for, and does not trouble the employee when it fails", async () => {
    const asha = await addPerson(await addProject(), "Asha");
    await submitAndAnnounce(asha);
    expect(sent).toEqual([]);
    vi.stubEnv("RESEND_API_KEY", "");
    await expect(announceSubmission("not-an-id")).resolves.toBeUndefined();
    vi.stubEnv("RESEND_API_KEY", "test-key");
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(announceSubmission("not-an-id")).resolves.toBeUndefined();
    expect(quiet.mock.calls).toEqual([["Emails not queued:", "Could not queue emails"]]);
    quiet.mockRestore();
  });
});

describe("sending", () => {
  it("never repeats an email, however often or at once the job runs", async () => {
    const projectId = await addProject({ share: true });
    const people = [await addPerson(projectId, "Asha"), await addPerson(projectId, "Ben"), await addPerson(projectId, "Chen")];
    await Promise.all([sendReportEmails(url), sendReportEmails(url), sendReportEmails(url)]);
    await sendReportEmails(url);
    expect(recipients()).toEqual([adminEmail, ...people.map(({ email }) => email)].sort());
  });

  it("records a refused email and tries it again in the next run, not the same one", async () => {
    await addPerson(await addProject());
    answer = () => new Response("{}", { status: 500 });
    expect(await sendReportEmails(url)).toEqual({ sent: 0, failed: 1 });
    expect(await log()).toMatchObject([{ status: "failed", attempts: 1, error: "email service answered 500" }]);
    answer = ok;
    expect(await sendReportEmails(url)).toEqual({ sent: 0, failed: 0 });
    await nextDay();
    expect(await sendReportEmails(url)).toEqual({ sent: 1, failed: 0 });
    expect(await log()).toMatchObject([{ status: "sent", attempts: 2, error: null }]);
  });

  it("gives up after five tries", async () => {
    await addPerson(await addProject());
    answer = () => new Response("{}", { status: 422 });
    for (let run = 0; run < 7; run += 1) {
      await sendReportEmails(url);
      await nextDay();
    }
    expect(sent).toHaveLength(5);
  });

  it("asks once more with the same key when no answer comes, then leaves it alone", async () => {
    await addPerson(await addProject());
    answer = () => {
      throw new Error("timed out");
    };
    await sendReportEmails(url);
    expect(sent).toHaveLength(2);
    expect(sent[0].key).toBeTruthy();
    expect(sent[1].key).toBe(sent[0].key);
    answer = ok;
    await nextDay();
    await sendReportEmails(url);
    expect(sent).toHaveLength(2);
    expect(await log()).toMatchObject([{ status: "sending", error: "no answer from the email service" }]);
  });

  it("stops at the service's limit and goes on in the next run", async () => {
    const projectId = await addProject({ share: true });
    await addPerson(projectId, "Asha");
    answer = () => new Response("{}", { status: 429 });
    await sendReportEmails(url);
    expect(sent).toHaveLength(1);
    answer = ok;
    await nextDay();
    expect(await sendReportEmails(url)).toEqual({ sent: 2, failed: 0 });
  });

  it("stays under 90 emails in a day", async () => {
    const projectId = await addProject();
    await addPerson(projectId);
    await sql(
      `insert into public.email_log (key, kind, project_id, week_start, recipient, profile_id, status, started_at)
       select 'filler ' || n, 'digest', $1, $2, $3, $4, 'sent', now() from generate_series(1, 89) n`,
      [projectId, week, adminEmail, adminId],
    );
    const second = await createManager();
    await sql("delete from public.email_settings where profile_id = $1", [second]);
    expect(await sendReportEmails(url)).toEqual({ sent: 1, failed: 0 });
    await sql("update public.email_log set started_at = now() - interval '1 day' where key like 'filler %'");
    expect(await sendReportEmails(url)).toEqual({ sent: 1, failed: 0 });
    expect(recipients()).toEqual([adminEmail, await emailOf(second)].sort());
  });
});

describe("the daily job", () => {
  const call = (authorization?: string) =>
    GET(new NextRequest(`${url}/api/cron/emails`, { headers: authorization ? { authorization } : {} }));

  it("runs only with the right secret", async () => {
    await addPerson(await addProject());
    for (const wrong of [undefined, "", "Bearer ", "Bearer wrong", "a-long-test-secret", "bearer a-long-test-secret"]) {
      expect((await call(wrong)).status).toBe(401);
    }
    vi.stubEnv("CRON_SECRET", "");
    for (const guess of ["Bearer ", "Bearer undefined"]) expect((await call(guess)).status).toBe(401);
    expect(sent).toEqual([]);
    vi.stubEnv("CRON_SECRET", "a-long-test-secret");
    const response = await call("Bearer a-long-test-secret");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ sent: 1, failed: 0, held: 0, reviews: { synced: 0, failed: 0 }, leavers: { finished: expect.any(Number), erased: 0 }, escalated: { items: expect.any(Number), emails: expect.any(Number) }, morning: expect.any(Number) });
  });

  it("does nothing until email is set up, and accepts the older sender name", async () => {
    await addPerson(await addProject());
    vi.stubEnv("EMAIL_FROM", "");
    expect(await (await call("Bearer a-long-test-secret")).json()).toMatchObject({ status: "Email isn't set up" });
    expect(await log()).toEqual([]);
    vi.stubEnv("ACCESS_REQUEST_EMAIL_FROM", "Old <old@example.com>");
    expect(await (await call("Bearer a-long-test-secret")).json()).toEqual({ sent: 1, failed: 0, held: 0, reviews: { synced: 0, failed: 0 }, leavers: { finished: expect.any(Number), erased: 0 }, escalated: { items: expect.any(Number), emails: expect.any(Number) }, morning: expect.any(Number) });
    vi.stubEnv("ACCESS_REQUEST_EMAIL_FROM", "");
  });
});

describe("access", () => {
  it("lets teammates read submitted reports only while sharing is on", async () => {
    const projectId = await addProject({ share: true });
    const asha = await addPerson(projectId, "Asha");
    const ben = await addPerson(projectId, "Ben");
    const outsider = await addPerson(await addProject({ share: true }), "Outsider");
    const submitted = await asha.write();
    const draft = await asha.write(false, addDays(week, -7));
    await sql("insert into public.report_activity (report_id, status, activity, collected_at) values ($1, 'collected', '{}', now())", [submitted]);
    const read = async (api: typeof ben.api) => (await api.from("weekly_reports").select("id").in("id", [submitted, draft])).data!.map(({ id }) => id);
    const listed = async (api: typeof ben.api) => (await api.rpc("team_reports")).data!.map(({ report_id }) => report_id);
    const author = async (api: typeof ben.api, id: string) => (await api.rpc("team_report_author", { p_report_id: id })).data;

    expect(await read(ben.api)).toEqual([submitted]);
    expect(await listed(ben.api)).toEqual([submitted]);
    expect(await listed(asha.api)).toEqual([]);
    expect(await author(ben.api, submitted)).toBe("Asha");
    expect(await author(ben.api, draft)).toBeNull();
    expect((await ben.api.from("report_activity").select("report_id")).data).toEqual([]);
    expect(await read(outsider.api)).toEqual([]);
    expect(await listed(outsider.api)).toEqual([]);
    expect(await author(outsider.api, submitted)).toBeNull();

    await apiClient(adminId).rpc("reopen_report", { p_report_id: submitted });
    expect(await read(ben.api)).toEqual([]);
    await asha.write();
    expect(await read(ben.api)).toEqual([submitted]);

    await sql("update public.projects set share_reports = false where id = $1", [projectId]);
    expect(await read(ben.api)).toEqual([]);
    expect(await listed(ben.api)).toEqual([]);
    expect(await author(ben.api, submitted)).toBeNull();
    expect((await asha.api.from("weekly_reports").select("id")).data).toHaveLength(2);

    await sql("update public.projects set share_reports = true where id = $1", [projectId]);
    await sql("update public.employees set status = 'archived' where id = $1", [ben.id]);
    expect(await read(ben.api)).toEqual([]);
  });

  it("keeps email settings to each person, and the log to admins and the server", async () => {
    const asha = await addPerson(await addProject(), "Asha");
    const ben = await addPerson(await addProject(), "Ben");
    const mine = { profile_id: asha.profileId, digests: false };
    expect((await asha.api.from("email_settings").upsert(mine)).error).toBeNull();
    expect((await asha.api.from("email_settings").upsert({ ...mine, digests: true })).error).toBeNull();
    expect((await ben.api.from("email_settings").select("profile_id")).data).toEqual([]);
    expect((await ben.api.from("email_settings").upsert(mine)).error?.code).toBe("42501");
    expect((await asha.api.from("email_settings").update({ profile_id: ben.profileId }).eq("profile_id", asha.profileId)).error?.code).toBe("42501");
    const pending = await createUserWithRole("pending");
    expect((await apiClient(pending).from("email_settings").upsert({ profile_id: pending })).error?.code).toBe("42501");

    await sendReportEmails(url);
    const admin = apiClient(adminId);
    expect((await admin.from("email_log").select("id")).data!.length).toBeGreaterThan(0);
    expect((await asha.api.from("email_log").select("id")).data).toEqual([]);
    expect((await admin.from("email_log").update({ status: "queued" }).eq("status", "sent")).error?.code).toBe("42501");
    for (const api of [admin, asha.api, apiClient()]) {
      expect((await api.rpc("queue_report_emails")).error?.code).toBe("42501");
      expect((await api.rpc("claim_email")).error?.code).toBe("42501");
      expect((await api.rpc("digest_content", { p_project_id: crypto.randomUUID(), p_week_start: week })).error?.code).toBe("42501");
    }
  });
});
