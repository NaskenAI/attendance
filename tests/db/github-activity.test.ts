import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Activity } from "@/lib/activity";
import { addDays } from "@/lib/dates";
import { beginActivity, connectGitHub, failActivity, saveActivity, saveLogin, saveSummary, type ActivityRun } from "@/lib/privileged";
import { addEmployeeRow, addProjectRow } from "../helpers/project-data";
import { apiClient, createAuthUser, createUserWithRole, db, sql, stack, uniqueEmail } from "../helpers/supabase";

const snapshot: Activity = { repositories: [], cut: [] };
let admin: ReturnType<typeof apiClient>;
let week: string;
let lastAccount = Date.now() * 100;

beforeAll(async () => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", stack.API_URL);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", stack.PUBLISHABLE_KEY);
  vi.stubEnv("SUPABASE_SECRET_KEY", stack.SECRET_KEY);
  admin = apiClient(await createUserWithRole("admin"));
  [{ week }] = await sql<{ week: string }>("select (date_trunc('week', now() at time zone 'Asia/Kolkata')::date - 7)::text as week");
});
afterAll(() => db.end());

/** An employee with a submitted report, a repository and a connected account. */
async function setUp({ connect = true, repositories = ["NaskenAI/demo"] } = {}) {
  const projectId = await addProjectRow("GitHub project");
  await sql("update public.projects set reports_from = '2020-01-01' where id = $1", [projectId]);
  for (const name of repositories) await admin.from("project_repositories").insert({ project_id: projectId, full_name: name });
  const email = uniqueEmail("coder");
  const employeeId = await addEmployeeRow(projectId, "Coder Example", { email, start: addDays(week, -7) });
  const profileId = await createAuthUser(email);
  const api = apiClient(profileId);
  const account = { id: ++lastAccount, login: "octo-example" };
  if (connect) await connectGitHub(profileId, account);
  const { data: reportId } = await api.rpc("save_my_report", { p_week_start: week, p_done: "Work", p_next_steps: "", p_blockers: "", p_submit: true });
  return { projectId, employeeId, profileId, api, account, reportId: reportId! };
}

describe("a snapshot", () => {
  let mine: Awaited<ReturnType<typeof setUp>>;
  let run: ActivityRun;
  beforeEach(async () => {
    mine = await setUp();
    run = (await beginActivity(mine.reportId, false)) as ActivityRun;
    await saveActivity(run.run, snapshot);
  });

  it("can be read by its employee and admins, and by nobody else", async () => {
    const read = (api: typeof admin) => api.from("report_activity").select("status").eq("report_id", mine.reportId);
    expect((await read(mine.api)).data).toEqual([{ status: "collected" }]);
    expect((await read(admin)).data).toEqual([{ status: "collected" }]);
    expect((await read((await setUp()).api)).data).toEqual([]);
  });

  it("cannot be added, changed or deleted by an employee or an admin", async () => {
    const bare = await setUp();
    for (const [api, other] of [[mine.api, bare.reportId], [bare.api, bare.reportId], [admin, bare.reportId]] as const) {
      expect((await api.from("report_activity").insert({ report_id: other })).error?.code).toBe("42501");
      const forged = { activity: { repositories: ["forged"] } };
      expect((await api.from("report_activity").upsert({ report_id: mine.reportId, ...forged })).error?.code).toBe("42501");
      expect((await api.from("report_activity").update(forged).eq("report_id", mine.reportId)).error?.code).toBe("42501");
      expect((await api.from("report_activity").delete().eq("report_id", mine.reportId)).error?.code).toBe("42501");
      expect((await api.rpc("begin_activity", { p_report_id: mine.reportId, p_retry: true })).error?.code).toBe("42501");
    }
    const [row] = await sql("select activity, retries from public.report_activity where report_id = $1", [mine.reportId]);
    expect(row).toEqual({ activity: snapshot, retries: 0 });
    expect(await sql("select 1 from public.report_activity where report_id = $1", [bare.reportId])).toEqual([]);
  });

  it("covers the week in the project's timezone", () => {
    expect(new Date(run.from).toISOString()).toBe(`${addDays(week, -1)}T18:30:00.000Z`);
    expect(new Date(run.until).toISOString()).toBe(`${addDays(week, 6)}T18:30:00.000Z`);
    expect(run).toMatchObject({ github_user_id: mine.account.id, repositories: ["NaskenAI/demo"] });
  });

  it("survives a failed refresh, and ignores an attempt that was replaced", async () => {
    const second = (await beginActivity(mine.reportId, true)) as ActivityRun;
    await saveActivity(run.run, { repositories: [], cut: ["late answer"] });
    await saveSummary(run.run, { bullets: [] });
    await failActivity(second.run);
    const [row] = await sql("select status, activity, summary from public.report_activity where report_id = $1", [mine.reportId]);
    expect(row).toEqual({ status: "failed", activity: snapshot, summary: null });
  });

  it("can be collected again five times, one at a time", async () => {
    const first = (await beginActivity(mine.reportId, true)) as ActivityRun;
    expect(await beginActivity(mine.reportId, true)).toBeNull();
    await failActivity(first.run);
    for (let retry = 2; retry <= 5; retry += 1) await failActivity(((await beginActivity(mine.reportId, true)) as ActivityRun).run);
    expect(await beginActivity(mine.reportId, true)).toBe("limit");
  });

  it("can be tried again when an attempt died", async () => {
    await beginActivity(mine.reportId, true);
    await sql("update public.report_activity set started_at = now() - interval '3 minutes' where report_id = $1", [mine.reportId]);
    expect(await beginActivity(mine.reportId, true)).toMatchObject({ repositories: ["NaskenAI/demo"] });
  });

  it("goes when the employee is permanently deleted", async () => {
    await sql("delete from public.employees where id = $1", [mine.employeeId]);
    expect(await sql("select 1 from public.report_activity where report_id = $1", [mine.reportId])).toEqual([]);
    expect(await sql("select 1 from public.github_accounts where employee_id = $1", [mine.employeeId])).toEqual([]);
    expect(await sql("select 1 from public.audit_log where entity_id = $1 and (before::text || after::text) like '%octo-example%'", [mine.employeeId])).toEqual([]);
  });
});

describe("nothing is collected", () => {
  it("without an account, without repositories, or for a report that is not submitted", async () => {
    expect(await beginActivity((await setUp({ connect: false })).reportId, false)).toBeNull();
    expect(await beginActivity((await setUp({ repositories: [] })).reportId, false)).toBeNull();
    const { reportId } = await setUp();
    await admin.rpc("reopen_report", { p_report_id: reportId });
    expect(await beginActivity(reportId, false)).toBeNull();
  });
});

describe("a GitHub account", () => {
  it("cannot be claimed or changed without the server", async () => {
    const { api, profileId, employeeId } = await setUp({ connect: false });
    const claim = { employee_id: employeeId, github_user_id: 1, login: "someone-famous" };
    expect((await api.from("github_accounts").insert(claim)).error?.code).toBe("42501");
    expect((await api.rpc("connect_github", { p_profile_id: profileId, p_github_user_id: 1, p_login: "x" })).error?.code).toBe("42501");
    expect((await admin.from("github_accounts").insert(claim)).error?.code).toBe("42501");
    expect((await api.rpc("my_github")).data).toMatchObject({ login: null, repositories: ["NaskenAI/demo"] });
  });

  it("belongs to one employee, until that person is archived", async () => {
    const first = await setUp();
    const second = await setUp({ connect: false });
    expect(await connectGitHub(second.profileId, first.account)).toBe("taken");
    await admin.from("employees").update({ status: "archived" }).eq("id", first.employeeId);
    expect(await connectGitHub(second.profileId, first.account)).toBe("connected");
  });

  it("follows a changed username, and is disconnected by its owner or an admin only", async () => {
    const { api, account, employeeId, profileId } = await setUp();
    await saveLogin(account.id, "new-name");
    expect((await api.rpc("my_github")).data).toMatchObject({ login: "new-name" });
    const other = await setUp();
    expect((await other.api.rpc("disconnect_github", { p_employee_id: employeeId })).error?.code).toBe("42501");
    expect((await other.api.from("github_accounts").select("login").eq("employee_id", employeeId)).data).toEqual([]);
    expect((await api.rpc("disconnect_github", { p_employee_id: employeeId })).error).toBeNull();
    await connectGitHub(profileId, account);
    expect((await admin.rpc("disconnect_github", { p_employee_id: employeeId })).error).toBeNull();
    expect((await api.rpc("my_github")).data).toMatchObject({ login: null });
    const log = await sql("select action from public.audit_log where entity_id = $1 and action like 'github.%' order by id", [employeeId]);
    expect(log.map(({ action }) => action)).toEqual(["github.connected", "github.disconnected", "github.connected", "github.disconnected"]);
  });
});

describe("project repositories", () => {
  it("are edited by admins only, must look like owner/name, and stop at 20", async () => {
    const { projectId, api } = await setUp();
    const add = (full_name: string, as = admin) => as.from("project_repositories").insert({ project_id: projectId, full_name });
    expect((await add("a/b", api)).error?.code).toBe("42501");
    expect((await api.from("project_repositories").select("*")).data).toEqual([]);
    expect((await add("naskenai/DEMO")).error?.code).toBe("23505");
    for (const name of ["demo", "a/..", "a/b/c", "a/b?x=1", "-a/b"]) expect((await add(name)).error?.code, name).toBe("23514");
    for (let count = 2; count <= 20; count += 1) expect((await add(`a/r${count}`)).error).toBeNull();
    expect((await add("a/one-more")).status).toBe(409);
  });
});
