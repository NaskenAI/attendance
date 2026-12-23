import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays } from "@/lib/dates";
import type { ReportGrid, ReportWeek } from "@/lib/weekly-reports";
import { addEmployeeRow, addProjectRow, createManager, giveAccess } from "../helpers/project-data";
import { apiClient, createAuthUser, createUserWithRole, db, ensureSuperAdmin, sql, uniqueEmail } from "../helpers/database";

let adminId: string;
let thisWeek: string;
const weeksAgo = (count: number) => addDays(thisWeek, -7 * count);
const text = { p_done: "Built the form", p_next_steps: "Test it", p_blockers: "" };

beforeAll(async () => {
  adminId = await createManager();
  [{ thisWeek }] = await sql<{ thisWeek: string }>(
    `select date_trunc('week', now() at time zone 'Asia/Kolkata')::date::text as "thisWeek"`,
  );
});
afterAll(() => db.end());

/** A project that has used reports for a long time, with one signed-in employee. */
async function setUp({ start = weeksAgo(3), dueDay = 7 } = {}) {
  const projectId = await addProjectRow("Reports project");
  await sql("update public.projects set reports_from = '2020-01-01', report_due_weekday = $2 where id = $1", [projectId, dueDay]);
  const email = uniqueEmail("writer");
  const employeeId = await addEmployeeRow(projectId, "Writer Example", { email, start });
  const api = apiClient(await createAuthUser(email));
  const weeks = async () => ((await api.rpc("my_report_weeks")).data as ReportWeek[]).map(({ week_start, status }) => [week_start, status]);
  const save = (week: string, submit = false, words = text) => api.rpc("save_my_report", { p_week_start: week, ...words, p_submit: submit });
  return { projectId, employeeId, api, weeks, save };
}

describe("weeks", () => {
  it("run from the start date to this week, and are missing once overdue", async () => {
    const { weeks, projectId } = await setUp();
    // Due on Sunday: last week's report is never overdue yet, the one before always is.
    expect(await weeks()).toEqual([
      [thisWeek, "due"], [weeksAgo(1), "due"], [weeksAgo(2), "missing"], [weeksAgo(3), "missing"],
    ]);
    // Due on Monday: last week's is overdue from Tuesday.
    await sql("update public.projects set report_due_weekday = 1 where id = $1", [projectId]);
    const [{ day }] = await sql("select extract(isodow from now() at time zone 'Asia/Kolkata')::int as day");
    expect((await weeks())[1]).toEqual([weeksAgo(1), day > 1 ? "missing" : "due"]);
  });

  it("are optional when someone starts part-way through", async () => {
    const { weeks } = await setUp({ start: addDays(weeksAgo(3), 2) });
    expect((await weeks()).slice(2)).toEqual([[weeksAgo(2), "missing"], [weeksAgo(3), "optional"]]);
  });

  it("before reports were turned on are never asked for", async () => {
    const { weeks, projectId } = await setUp();
    const admin = apiClient(adminId);
    await admin.from("projects").update({ weekly_reports: false }).eq("id", projectId);
    expect(await weeks()).toEqual([]);
    await admin.from("projects").update({ weekly_reports: true }).eq("id", projectId);
    expect((await weeks()).map(([week]) => week)).toEqual([thisWeek]);
    const [{ today }] = await sql("select reports_from = (now() at time zone timezone)::date as today from public.projects where id = $1", [projectId]);
    expect(today).toBe(true);
  });

  it("follow the project's timezone", async () => {
    const rows = await sql<{ timezone: string; week: string; expected: string }>(
      `with p as (
         insert into public.projects (name, timezone) select 'Zone', z from unnest(array['Pacific/Kiritimati', 'Pacific/Pago_Pago']) z
         returning id, timezone
       ), e as (
         insert into public.employees (project_id, full_name, start_date) select id, 'Zoned', '2020-01-01' from p returning project_id
       ) select p.timezone, p.id::text as week, date_trunc('week', now() at time zone p.timezone)::date::text as expected from p`,
    );
    for (const { week: id, expected } of rows) {
      const [row] = await sql("select max(week_start)::text as newest from private.report_weeks($1)", [id]);
      expect(row.newest).toBe(expected);
    }
  });
});

describe("writing a report", () => {
  it("keeps a draft private, then locks on submit", async () => {
    const { api, save, employeeId, weeks } = await setUp();
    expect((await save(weeksAgo(1), false, { ...text, p_done: "" })).error).toBeNull();
    expect((await weeks())[1]).toEqual([weeksAgo(1), "draft"]);
    const admin = apiClient(adminId);
    expect((await admin.from("weekly_reports").select("*").eq("employee_id", employeeId)).data).toEqual([]);

    const { data: id } = await save(weeksAgo(1), true);
    expect((await weeks())[1]).toEqual([weeksAgo(1), "submitted"]);
    expect((await admin.from("weekly_reports").select("done, late").eq("id", id!)).data).toEqual([{ done: "Built the form", late: false }]);
    for (const submit of [false, true]) expect((await save(weeksAgo(1), submit, { ...text, p_done: "Changed" })).status).toBe(409);
    expect((await api.from("weekly_reports").select("done")).data).toEqual([{ done: "Built the form" }]);
  });

  it("marks a report submitted after the due day as late", async () => {
    const { save, weeks } = await setUp();
    await save(weeksAgo(2), true);
    expect((await weeks())[2]).toEqual([weeksAgo(2), "late"]);
  });

  it("needs the first box, and limits each to 5,000 characters", async () => {
    const { save } = await setUp();
    expect((await save(thisWeek, true, { ...text, p_done: "  " })).error?.code).toBe("23514");
    expect((await save(thisWeek, false, { ...text, p_blockers: "x".repeat(5001) })).error?.code).toBe("23514");
    expect((await save(thisWeek, false, { ...text, p_done: "x".repeat(5000) })).error).toBeNull();
  });

  it("works only for a Monday between the start date and this week", async () => {
    const { save } = await setUp();
    for (const week of [addDays(thisWeek, 7), addDays(thisWeek, 1), weeksAgo(4)]) {
      expect((await save(week)).error?.code, week).toBe("22023");
    }
  });
});

describe("reopening", () => {
  it("lets the employee submit again, stays on time, and is logged without the text", async () => {
    const { save, weeks, employeeId, projectId } = await setUp();
    const { data: id } = await save(weeksAgo(1), true);
    const admin = apiClient(adminId);
    // Even once the due date has passed, a report that was on time stays so.
    await sql("update public.weekly_reports set due_on = '2020-01-01' where id = $1", [id]);
    expect((await admin.rpc("reopen_report", { p_report_id: id! })).error).toBeNull();
    expect((await weeks())[1]).toEqual([weeksAgo(1), "reopened"]);
    expect((await admin.rpc("reopen_report", { p_report_id: id! })).error?.code).toBe("P0002");
    await save(weeksAgo(1), true, { ...text, p_done: "Secret second version" });
    expect((await weeks())[1]).toEqual([weeksAgo(1), "submitted"]);

    const log = await sql("select action, related_id, before, after from public.audit_log where entity = 'report' and entity_id = $1 order by id", [employeeId]);
    expect(log.map((entry) => entry.action)).toEqual(["report.submitted", "report.reopened", "report.submitted"]);
    expect(log[0]).toMatchObject({ related_id: projectId, before: null, after: { week_start: weeksAgo(1), late: false } });
    expect(JSON.stringify(log)).not.toMatch(/Built|Secret/);
  });

  it("works even after reports are turned off", async () => {
    const { save, projectId, weeks } = await setUp();
    const { data: id } = await save(weeksAgo(1), true);
    await apiClient(adminId).rpc("reopen_report", { p_report_id: id! });
    await sql("update public.projects set weekly_reports = false where id = $1", [projectId]);
    expect((await save(weeksAgo(1), true)).error).toBeNull();
    expect(await weeks()).toEqual([[weeksAgo(1), "submitted"]]);
    expect((await save(thisWeek)).error?.code).toBe("22023");
  });
});

describe("access", () => {
  it("an employee reads only their own reports and writes to none directly", async () => {
    const me = await setUp();
    const other = await setUp();
    const { data: mine } = await me.save(weeksAgo(1), true);
    await other.save(weeksAgo(1), true);
    expect((await me.api.from("weekly_reports").select("id")).data).toEqual([{ id: mine }]);
    const row = { employee_id: me.employeeId, week_start: weeksAgo(2), done: "x" };
    const refused = await Promise.all([
      me.api.from("weekly_reports").insert(row),
      me.api.from("weekly_reports").update({ done: "x", status: "draft" }).eq("id", mine!),
      me.api.from("weekly_reports").delete().eq("id", mine!),
      me.api.rpc("reopen_report", { p_report_id: mine! }),
      apiClient(adminId).from("weekly_reports").update({ done: "x" }).eq("id", mine!),
    ]);
    for (const { error } of refused) expect(error?.code).toBe("42501");
    expect((await me.api.rpc("weekly_report_grid")).data).toBeNull();
  });

  it("nobody but an employee can write, and access ends when they are archived", async () => {
    const { api, save, employeeId } = await setUp();
    for (const role of ["pending", "revoked", "admin"] as const) {
      const outsider = apiClient(await createUserWithRole(role));
      expect((await outsider.rpc("save_my_report", { p_week_start: thisWeek, ...text })).error?.code).toBe("42501");
      expect((await outsider.rpc("my_report_weeks")).data).toEqual([]);
      if (role !== "admin") {
        expect((await outsider.from("weekly_reports").select("*")).data).toEqual([]);
        expect((await outsider.rpc("weekly_report_grid")).data).toBeNull();
      }
    }
    await save(thisWeek, true);
    await sql("update public.employees set status = 'archived' where id = $1", [employeeId]);
    expect((await save(weeksAgo(1))).error?.code).toBe("42501");
    expect((await api.from("weekly_reports").select("*")).data).toEqual([]);
  });

  it("deleting an employee deletes their reports", async () => {
    const { save, employeeId } = await setUp();
    await save(thisWeek, true);
    await sql("delete from public.employees where id = $1", [employeeId]);
    expect(await sql("select 1 from public.weekly_reports where employee_id = $1", [employeeId])).toEqual([]);
  });
});

describe("the admin grid", () => {
  const grid = async (projectId: string, options = {}) =>
    ((await apiClient(adminId).rpc("weekly_report_grid", { p_project_id: projectId, ...options })).data as unknown as ReportGrid).projects;

  it("shows every status, and no way into a draft", async () => {
    const { projectId, employeeId, save } = await setUp();
    await save(thisWeek);
    const { data: submitted } = await save(weeksAgo(1), true);
    const { data: late } = await save(weeksAgo(2), true);
    const [project] = await grid(projectId);
    expect(project.weeks).toEqual([weeksAgo(3), weeksAgo(2), weeksAgo(1), thisWeek]);
    expect(project.employees).toEqual([
      expect.objectContaining({
        id: employeeId,
        weeks: {
          [weeksAgo(3)]: { status: "missing", report_id: null },
          [weeksAgo(2)]: { status: "late", report_id: late },
          [weeksAgo(1)]: { status: "submitted", report_id: submitted },
          [thisWeek]: { status: "draft", report_id: null },
        },
      }),
    ]);
  });

  it("counts a week in a period when any of its days are", async () => {
    const { projectId } = await setUp();
    const [project] = await grid(projectId, { p_period: "custom", p_from: addDays(weeksAgo(2), 6), p_to: weeksAgo(1) });
    expect(project.weeks).toEqual([weeksAgo(2), weeksAgo(1)]);
  });

  it("asks nothing of someone after they leave", async () => {
    const { projectId, employeeId } = await setUp();
    await sql("update public.employees set status = 'archived' where id = $1", [employeeId]);
    await sql("update public.employees set archived_at = ($2::date + 2)::timestamp at time zone 'Asia/Kolkata' where id = $1", [employeeId, weeksAgo(2)]);
    const [project] = await grid(projectId);
    expect(project.employees[0].weeks).toEqual({
      [weeksAgo(3)]: { status: "missing", report_id: null },
      [weeksAgo(2)]: { status: "optional", report_id: null },
    });
  });
});

it("a project saves its report settings", async () => {
  const api = apiClient(adminId);
  const base = { p_name: "Settings", p_timezone: "Asia/Kolkata", p_threshold: 75, p_weekdays: [] };
  const { data: id } = await apiClient(await ensureSuperAdmin()).rpc("save_project", base);
  await giveAccess(adminId, id!);
  const read = async () => (await api.from("projects").select("weekly_reports, report_due_weekday").eq("id", id!).single()).data;
  expect(await read()).toEqual({ weekly_reports: true, report_due_weekday: 1 });
  await api.rpc("save_project", { ...base, p_id: id!, p_weekly_reports: false, p_report_due_weekday: 3 });
  expect(await read()).toEqual({ weekly_reports: false, report_due_weekday: 3 });
  expect((await api.from("projects").update({ reports_from: "2020-01-01" }).eq("id", id!)).error?.code).toBe("42501");
});
