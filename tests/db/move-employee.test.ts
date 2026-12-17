import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { addDays, todayIn } from "@/lib/dates";
import { addEmployeeRow, addMeetingRow, addProjectRow, giveAccess, tick, uniqueCode } from "../helpers/project-data";
import { apiClient, createAuthUser, createUserWithRole, db, ensureSuperAdmin, roleOf, sql, uniqueEmail } from "../helpers/supabase";

const today = todayIn("Asia/Kolkata");
const day = (offset: number) => addDays(today, offset);
/** The Monday of this week, or of one before it. */
const monday = (weeksAgo = 0) => {
  const weekday = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7;
  return addDays(today, -weekday - 7 * weeksAgo);
};

let superAdmin: string;
let manager: string;
let from: string;
let to: string;
afterAll(() => db.end());
beforeAll(async () => {
  superAdmin = await ensureSuperAdmin();
  manager = await createUserWithRole("admin");
});
beforeEach(async () => {
  from = await addReportingProject("Old");
  to = await addReportingProject("New");
  await giveAccess(manager, from);
  await giveAccess(manager, to);
});

async function addReportingProject(name: string) {
  const id = await addProjectRow(name);
  await sql("update public.projects set start_date = $2, weekly_reports = true, reports_from = $2 where id = $1", [id, day(-60)]);
  return id;
}

async function addPerson(options: { start?: string; code?: string } = {}) {
  const email = uniqueEmail("mover");
  const employeeId = await addEmployeeRow(from, "Mo Mover", { email, start: options.start ?? day(-40), code: options.code });
  const id = await createAuthUser(email);
  return { id, email, employeeId, api: apiClient(id) };
}

const move = async (employeeId: string, options: { by?: string; project?: string; date?: string } = {}) =>
  apiClient(options.by ?? superAdmin).rpc("move_employee", { p_employee_id: employeeId, p_project_id: options.project ?? to, p_date: options.date });
const moved = async (...args: Parameters<typeof move>) => {
  const { data, error } = await move(...args);
  expect(error).toBeNull();
  return data!;
};

async function addReport(employeeId: string, week: string, status: "draft" | "submitted" | "reopened") {
  const sent = status === "draft" ? null : new Date().toISOString();
  const [row] = await sql<{ id: string }>(
    `insert into public.weekly_reports (employee_id, week_start, done, status, submitted_at, due_on, late)
     values ($1, $2, 'Work', $3, $4, $5, $6) returning id`,
    [employeeId, week, status, sent, sent && addDays(week, 7), sent && false],
  );
  return row.id;
}
const record = async (id: string) =>
  (await sql<{ project_id: string; status: string; profile_id: string | null; employee_id: string | null; full_name: string; start: string; moved_to: string | null; moved_on: string | null; last: string | null }>(
    `select e.project_id, e.status::text, profile_id, employee_id, full_name, e.start_date::text as start, moved_to, moved_on::text,
       (archived_at at time zone 'Asia/Kolkata')::date::text as last from public.employees e where id = $1`, [id]))[0];
type Report = { employees: { id: string; moved: boolean; archived: boolean; expected: number; attended: number; missed: number }[] };
const report = async (project: string) =>
  ((await apiClient(superAdmin).rpc("attendance_report", { p_project_id: project })).data as Report).employees;
type Register = { people: { id: string; moved: boolean; marks: string[] }[] };
const register = async (project: string) =>
  ((await apiClient(superAdmin).rpc("project_register", { p_project_id: project })).data as Register).people;

describe("the person", () => {
  it("is the same one afterwards, without signing in or connecting again", async () => {
    const code = uniqueCode();
    const person = await addPerson({ code });
    await sql("insert into public.github_accounts (employee_id, github_user_id, login) values ($1, $2, 'mo-mover')", [person.employeeId, Date.now()]);
    const id = await moved(person.employeeId, { date: day(-3) });

    expect(await record(id)).toMatchObject({ project_id: to, status: "active", profile_id: person.id, employee_id: code, start: day(-3), moved_to: null });
    expect(await record(person.employeeId)).toMatchObject({
      project_id: from, status: "archived", profile_id: null, employee_id: code, moved_to: id, moved_on: day(-3), last: day(-4),
    });
    expect(await roleOf(person.id)).toBe("employee");
    // The session they already had still works, and shows the new project.
    expect((await person.api.rpc("my_account")).data).toMatchObject({ id, project_id: to, project_name: "New", employee_id: code });
    expect((await person.api.rpc("my_github")).data).toMatchObject({ login: "mo-mover", employee_id: id });
    expect((await person.api.from("github_accounts").select("login")).data).toEqual([{ login: "mo-mover" }]);
  });

  it("can be someone who never signed in, and is linked when they do", async () => {
    const email = uniqueEmail("waiting");
    const id = await moved(await addEmployeeRow(from, "Not Yet", { email, start: day(-9) }));
    expect((await record(id)).start).toBe(today);
    const account = await createAuthUser(email);
    expect((await record(id)).profile_id).toBe(account);
    expect(await moved(await addEmployeeRow(from, "No Email", { start: day(-9) }))).toBeTruthy();
  });

  it("loses a tech lead level, and can be given one on the new project", async () => {
    const person = await addPerson();
    await giveAccess(person.id, from, "manage");
    await moved(person.employeeId);
    expect(await sql("select 1 from public.project_access where profile_id = $1", [person.id])).toEqual([]);
    expect((await person.api.from("projects").select("id")).data).toEqual([]);
    expect((await apiClient(superAdmin).rpc("set_project_access", { p_profile_id: person.id, p_project_id: from, p_level: "view" })).error?.code).toBe("22023");
    expect((await apiClient(superAdmin).rpc("set_project_access", { p_profile_id: person.id, p_project_id: to, p_level: "view" })).error).toBeNull();
  });

  it("keeps one name and one ID, which nobody else can take", async () => {
    const code = uniqueCode();
    const person = await addPerson({ code });
    const id = await moved(person.employeeId);
    await expect(addEmployeeRow(from, "Someone Else", { code: code.toLowerCase() })).rejects.toThrow(/employees_employee_id_key/);
    const next = uniqueCode();
    const { error } = await apiClient(manager).from("employees").update({ employee_id: next, full_name: "Mo New" }).eq("id", id);
    expect(error).toBeNull();
    expect(await record(person.employeeId)).toMatchObject({ employee_id: next, full_name: "Mo New", status: "archived" });
    expect((await person.api.rpc("set_my_name", { p_full_name: "Mo Own" })).error).toBeNull();
    expect((await record(person.employeeId)).full_name).toBe("Mo Own");
  });

  it("is logged once, with both projects and the date", async () => {
    const person = await addPerson();
    const id = await moved(person.employeeId, { date: day(-2) });
    const entries = await sql(
      "select action, actor_id, entity_id, related_id, before, after from public.audit_log where entity_id in ($1, $2) and action not like '%linked' and action <> 'employee.created' order by id",
      [person.employeeId, id],
    );
    expect(entries).toEqual([
      { action: "employee.moved", actor_id: superAdmin, entity_id: id, related_id: to, before: { project: "Old" }, after: { project: "New", date: day(-2) } },
    ]);
  });
});

describe("attendance", () => {
  it("stays with the old project up to the day before, and starts in the new one on the day", async () => {
    const person = await addPerson();
    const [oldBefore, oldMissed, oldAfter] = [await addMeetingRow(from, day(-5)), await addMeetingRow(from, day(-4)), await addMeetingRow(from, day(-2))];
    const [newBefore, newOn] = [await addMeetingRow(to, day(-4)), await addMeetingRow(to, day(-3))];
    await tick(oldBefore, person.employeeId);
    const id = await moved(person.employeeId, { date: day(-3) });

    expect(await report(from)).toEqual([expect.objectContaining({ id: person.employeeId, moved: true, archived: true, expected: 2, attended: 1, missed: 1 })]);
    expect(await report(to)).toEqual([expect.objectContaining({ id, moved: false, archived: false, expected: 1, attended: 0, missed: 1 })]);
    expect(await register(from)).toEqual([expect.objectContaining({ id: person.employeeId, moved: true, marks: ["attended", "missed", "not_expected"] })]);
    expect(await register(to)).toEqual([expect.objectContaining({ id, moved: false, marks: ["not_expected", "missed"] })]);

    const expectedAt = async (meeting: string) =>
      ((await apiClient(superAdmin).rpc("meeting_checklist", { p_meeting_id: meeting })).data as { employees: { id: string }[] }).employees.map((one) => one.id);
    expect(await expectedAt(oldMissed)).toEqual([person.employeeId]);
    expect(await expectedAt(oldAfter)).toEqual([]);
    expect(await expectedAt(newBefore)).toEqual([]);
    expect(await expectedAt(newOn)).toEqual([id]);

    // Their own page adds both together.
    const { data } = await person.api.rpc("my_attendance", { p_period: "all" });
    const mine = data as unknown as { project: null; employees: { expected: number; attended: number; percent: number; attended_at: number[]; missed_at: number[] }[]; meetings: ({ project_name: string; meeting_date: string } | null)[] };
    expect(mine.project).toBeNull();
    expect(mine.employees).toEqual([expect.objectContaining({ id, expected: 3, attended: 1, missed: 2, percent: 33.3 })]);
    const at = (position: number) => mine.meetings[position - 1];
    expect(mine.employees[0].attended_at.map(at)).toEqual([expect.objectContaining({ project_name: "Old", meeting_date: day(-5) })]);
    expect(mine.employees[0].missed_at.map(at)).toEqual(
      expect.arrayContaining([expect.objectContaining({ project_name: "Old", meeting_date: day(-4) }), expect.objectContaining({ project_name: "New", meeting_date: day(-3) })]),
    );
    expect(mine.meetings.filter(Boolean)).toHaveLength(3);
  });

  it("is never removed, even when it is after the move date", async () => {
    const person = await addPerson();
    await tick(await addMeetingRow(from, day(-1)), person.employeeId);
    await moved(person.employeeId, { date: day(-3) });
    expect(await report(from)).toEqual([expect.objectContaining({ expected: 1, attended: 1 })]);
  });

  it("survives moving on, and coming back", async () => {
    const person = await addPerson();
    await tick(await addMeetingRow(from, day(-6)), person.employeeId);
    const second = await moved(person.employeeId, { date: day(-4) });
    await addMeetingRow(to, day(-3));
    const third = await moved(second, { project: from, date: day(-2) });
    await tick(await addMeetingRow(from, day(-1)), third);
    expect((await report(from)).map(({ id, moved, attended }) => ({ id, moved, attended }))).toEqual(
      expect.arrayContaining([{ id: person.employeeId, moved: true, attended: 1 }, { id: third, moved: false, attended: 1 }]),
    );
    const { data } = await person.api.rpc("my_attendance", { p_period: "all" });
    expect(data).toMatchObject({ employees: [{ id: third, expected: 3, attended: 2 }] });

    // A tech lead still cannot touch what is their own, on the earlier record too.
    await giveAccess(person.id, from, "manage");
    const meeting = await addMeetingRow(from, day(-7));
    const { error } = await person.api.rpc("set_attended", { p_meeting_id: meeting, p_employee_id: person.employeeId, p_attended: true });
    expect(error?.message).toContain("your own attendance");
    await person.api.from("attendance").delete().eq("employee_id", person.employeeId);
    expect(await sql("select 1 from public.attendance where employee_id = $1", [person.employeeId])).toHaveLength(1);
    const old = await addReport(person.employeeId, monday(3), "submitted");
    expect((await person.api.rpc("reopen_report", { p_report_id: old })).error?.code).toBe("42501");
  });
});

describe("weekly reports", () => {
  type Week = { week_start: string; status: string; report_id: string | null; project_name: string };
  const weeks = async (api: ReturnType<typeof apiClient>) => (await api.rpc("my_report_weeks")).data as unknown as Week[];

  it("takes this week's draft along, and leaves earlier ones", async () => {
    const person = await addPerson();
    const draft = await addReport(person.employeeId, monday(), "draft");
    const older = await addReport(person.employeeId, monday(1), "draft");
    const sent = await addReport(person.employeeId, monday(2), "submitted");
    const id = await moved(person.employeeId);
    const owners = await sql("select id, employee_id from public.weekly_reports where id = any($1)", [[draft, older, sent]]);
    expect(Object.fromEntries(owners.map((row) => [row.id, row.employee_id]))).toEqual({ [draft]: id, [older]: person.employeeId, [sent]: person.employeeId });

    const mine = await weeks(person.api);
    expect(new Set(mine.map(({ week_start }) => week_start)).size).toBe(mine.length);
    expect(mine.slice(0, 3)).toMatchObject([
      { week_start: monday(), report_id: draft, project_name: "New", status: "draft" },
      { week_start: monday(1), report_id: older, project_name: "Old" },
      { week_start: monday(2), report_id: sent, project_name: "Old", status: "submitted" },
    ]);
    expect((await person.api.from("weekly_reports").select("id")).data).toHaveLength(3);

    // Last week's is still owed to the old project, and goes there.
    const { data } = await person.api.rpc("save_my_report", { p_week_start: monday(1), p_done: "Late", p_next_steps: "", p_blockers: "", p_submit: true });
    expect(data).toBe(older);
    expect((await person.api.rpc("save_my_report", { p_week_start: monday(), p_done: "Now", p_next_steps: "", p_blockers: "", p_submit: true })).data).toBe(draft);
    expect(await sql("select 1 from public.weekly_reports where employee_id in ($1, $2)", [person.employeeId, id])).toHaveLength(3);
  });

  it("leaves a submitted or reopened one, and the new project then expects none for that week", async () => {
    for (const status of ["submitted", "reopened"] as const) {
      const person = await addPerson();
      const sent = await addReport(person.employeeId, monday(), status);
      const id = await moved(person.employeeId, { date: monday() });
      expect((await sql("select employee_id from public.weekly_reports where id = $1", [sent]))[0].employee_id).toBe(person.employeeId);
      expect(await sql("select status from private.report_weeks($1, $2) where week_start = $3", [to, id, monday()])).toEqual([{ status: "optional" }]);
      expect((await weeks(person.api))[0]).toMatchObject({ report_id: sent, project_name: "Old", status });
    }
  });

  it("shows up to the move in the old project's grid, and from it in the new one's", async () => {
    const person = await addPerson();
    const id = await moved(person.employeeId, { date: monday(1) });
    const grid = async (project: string) => {
      const { data } = await apiClient(superAdmin).rpc("weekly_report_grid", { p_project_id: project });
      return (data as unknown as { projects: { employees: { id: string; moved: boolean; weeks: Record<string, { status: string }> }[] }[] }).projects[0].employees[0];
    };
    const [old, fresh] = [await grid(from), await grid(to)];
    expect(old).toMatchObject({ id: person.employeeId, moved: true });
    expect(Object.keys(old.weeks).sort().at(-1)).toBe(monday(2));
    expect(old.weeks[monday(2)].status).toBe("missing");
    expect(fresh).toMatchObject({ id, moved: false });
    expect(Object.keys(fresh.weeks).sort()[0]).toBe(monday(1));
  });
});

describe("GitHub", () => {
  it("counts for each project on its side of the move date", async () => {
    const person = await addPerson();
    const github = Date.now();
    await sql("insert into public.github_accounts (employee_id, github_user_id, login) values ($1, $2, 'mo-mover')", [person.employeeId, github]);
    await sql("insert into public.project_repositories (project_id, full_name) values ($1, 'example/old'), ($2, 'example/new')", [from, to]);
    const date = addDays(monday(1), 2);
    const before = await addReport(person.employeeId, monday(1), "submitted");
    const id = await moved(person.employeeId, { date });
    const after = await addReport(id, monday(), "submitted");
    const collect = async (reportId: string) => (await sql<{ a: { from: string; until: string; repositories: string[]; github_user_id: number } }>("select public.begin_activity($1, false) as a", [reportId]))[0].a;
    const ist = (at: string) => new Date(at).getTime();
    const midnight = (at: string) => new Date(`${at}T00:00:00+05:30`).getTime();
    const [one, two] = [await collect(before), await collect(after)];
    expect(one).toMatchObject({ github_user_id: github, repositories: ["example/old"] });
    expect([ist(one.from), ist(one.until)]).toEqual([midnight(monday(1)), midnight(date)]);
    expect(two).toMatchObject({ github_user_id: github, repositories: ["example/new"] });
    expect([ist(two.from), ist(two.until)]).toEqual([midnight(monday()), midnight(addDays(monday(), 7))]);
    expect((await apiClient(superAdmin).rpc("employee_github", { p_employee_id: person.employeeId })).data).toBe("mo-mover");

    const people = async (project: string) =>
      ((await apiClient(superAdmin).rpc("project_reviews", { p_project_id: project, p_period: "30-days" })).data as unknown as { people: object[] }).people;
    expect(await people(from)).toEqual([expect.objectContaining({ id: person.employeeId, moved: true, github_id: github })]);
    expect(await people(to)).toEqual([expect.objectContaining({ id, moved: false, github_id: github })]);
  });

  it("starts on the move date when they moved midweek", async () => {
    const person = await addPerson();
    await sql("insert into public.github_accounts (employee_id, github_user_id, login) values ($1, $2, 'mo-mover')", [person.employeeId, Date.now()]);
    await sql("insert into public.project_repositories (project_id, full_name) values ($1, 'example/new')", [to]);
    const date = addDays(monday(1), 3);
    const draft = await addReport(person.employeeId, monday(1), "draft");
    await moved(person.employeeId, { date });
    await sql("update public.weekly_reports set status = 'submitted', submitted_at = now(), due_on = week_start + 7, late = false where id = $1", [draft]);
    const [{ a }] = await sql<{ a: { from: string } }>("select public.begin_activity($1, false) as a", [draft]);
    expect(new Date(a.from).getTime()).toBe(new Date(`${date}T00:00:00+05:30`).getTime());
  });

  it("keeps their review history", async () => {
    const person = await addPerson();
    const teammate = await addEmployeeRow(from, "Tess Teammate", { email: uniqueEmail("mate"), start: day(-40) });
    const [mine, theirs] = [Date.now(), Date.now() + 1];
    await sql("insert into public.github_accounts (employee_id, github_user_id, login) values ($1, $2, 'mo'), ($3, $4, 'tess')", [person.employeeId, mine, teammate, theirs]);
    const repo = `example/r${mine}`;
    await sql("insert into public.project_repositories (project_id, full_name) values ($1, $2)", [from, repo]);
    const [{ id: pull }] = await sql<{ id: string }>(
      `insert into public.pull_requests (repo, number, title, url, author_id, author_login, state, draft, files_changed, additions, deletions, created_at, updated_at, merged_at)
       values ($1, 1, 'Fix', 'https://github.com/example/x/pull/1', $2, 'mo', 'merged', false, 1, 1, 1, now() - interval '2 days', now(), now()) returning id`, [repo, mine]);
    await sql("insert into public.review_requests (project_id, pull_request_id, requester_id, reviewer_id, email_status) values ($1, $2, $3, $4, 'sent')", [from, pull, person.employeeId, teammate]);
    await moved(person.employeeId);
    expect((await person.api.rpc("my_reviews")).data).toMatchObject({ connected: true, merged: 1, requests: [{ repo, reviewers: [{ name: "Tess Teammate" }] }] });
    expect((await person.api.from("review_requests").select("id")).data).toHaveLength(1);
    expect((await person.api.rpc("my_review_options")).data).toMatchObject({ requests_left: 9 });
  });
});

describe("who can move someone", () => {
  it("is the super admin, or an admin who manages both projects", async () => {
    expect((await move((await addPerson()).employeeId, { by: manager })).error).toBeNull();
    const half = await createUserWithRole("admin");
    const { employeeId } = await addPerson();
    await giveAccess(half, from);
    expect((await move(employeeId, { by: half })).error?.code).toBe("42501");
    await giveAccess(half, to, "view");
    expect((await move(employeeId, { by: half })).error?.code).toBe("42501");
    await giveAccess(half, from, "view");
    await giveAccess(half, to);
    expect((await move(employeeId, { by: half })).error?.code).toBe("42501");
    expect(await record(employeeId)).toMatchObject({ project_id: from, status: "active" });
  });

  it("is never a tech lead, for a teammate or for themselves, nor an employee", async () => {
    const lead = await addPerson();
    const mate = await addPerson();
    await giveAccess(lead.id, from, "manage");
    for (const target of [mate.employeeId, lead.employeeId]) expect((await move(target, { by: lead.id })).error?.code).toBe("42501");
    expect((await move(mate.employeeId, { by: mate.id })).error?.code).toBe("42501");
  });

  it("needs an active person, another active project, and a date they were here", async () => {
    const { employeeId } = await addPerson({ start: day(-10) });
    expect((await move(employeeId, { project: from })).error?.code).toBe("22023");
    expect((await move(employeeId, { date: day(1) })).error?.code).toBe("PT422");
    expect((await move(employeeId, { date: day(-11) })).error?.code).toBe("PT422");
    const closed = await addProjectRow("Closed");
    await sql("update public.projects set archived = true where id = $1", [closed]);
    expect((await move(employeeId, { project: closed })).error?.code).toBe("22023");
    await moved(employeeId);
    expect((await move(employeeId)).error?.code).toBe("22023");
  });
});

describe("the record left behind", () => {
  it("cannot be changed, restored or deleted on its own, and the link cannot be forged", async () => {
    const person = await addPerson();
    const id = await moved(person.employeeId);
    const api = apiClient(superAdmin);
    for (const change of [{ status: "active" as const }, { full_name: "Other" }, { moved_to: null, moved_on: null }]) {
      expect((await api.from("employees").update(change).eq("id", person.employeeId)).error?.code).toBe("42501");
    }
    await api.from("employees").delete().eq("id", person.employeeId);
    expect(await record(person.employeeId)).toBeTruthy();

    const other = await addPerson();
    const [{ person_id }] = await sql<{ person_id: string }>("select person_id from public.employees where id = $1", [id]);
    const forged = [
      await apiClient(manager).from("employees").update({ person_id }).eq("id", other.employeeId),
      await apiClient(manager).from("employees").insert({ project_id: to, full_name: "Forged", person_id, start_date: today }),
    ];
    expect(forged.map(({ error }) => error?.code)).toEqual(["42501", "42501"]);
    expect(await sql("select id from public.employees where person_id = $1 order by created_at", [person_id])).toHaveLength(2);

    // Deleting the person deletes all of it.
    expect((await api.from("employees").delete().eq("id", id)).error).toBeNull();
    expect(await sql("select 1 from public.employees where person_id = $1", [person_id])).toEqual([]);
  });

  it("is not used when they come back as an employee after being an admin", async () => {
    const person = await addPerson();
    const id = await moved(person.employeeId);
    await apiClient(superAdmin).rpc("make_admin", { p_employee_id: id });
    const { data, error } = await apiClient(superAdmin).rpc("make_employee", { p_profile_id: person.id, p_project_id: from, p_full_name: "Mo Mover" });
    expect(error).toBeNull();
    expect([id, person.employeeId]).not.toContain(data);
  });
});
