import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, todayIn } from "@/lib/dates";
import type { MyProject, ProjectOverview } from "@/lib/project-home";
import type { Register } from "@/lib/register";
import type { AttendanceReport } from "@/lib/report";
import { addEmployeeRow, addMeetingRow, addProjectRow, addScheduleRow, tick } from "../helpers/project-data";
import { apiClient, createAuthUser, createUserWithRole, db, ensureSuperAdmin, sql, uniqueEmail } from "../helpers/supabase";

const zone = "Asia/Kolkata";
const everyDay = [1, 2, 3, 4, 5, 6, 7];
const today = () => todayIn(zone);
let api: ReturnType<typeof apiClient>;

beforeAll(async () => {
  api = apiClient(await createUserWithRole("admin"));
});
afterAll(() => db.end());

type Overview = { employee_requests: number; admin_requests: number; projects: ProjectOverview[] };
async function overview(client = api, params: { p_archived?: boolean; p_project_id?: string } = {}) {
  const { data, error } = await client.rpc("projects_overview", params);
  if (error) throw error;
  return data as unknown as Overview;
}
const projectIn = async (id: string) => (await overview()).projects.find((project) => project.id === id)!;

/** A project with an employee who can sign in. */
async function withEmployee(start = "2026-01-01") {
  const projectId = await addProjectRow("Home");
  const email = uniqueEmail("home");
  const employeeId = await addEmployeeRow(projectId, "Me Example", { email, start });
  const client = apiClient(await createAuthUser(email));
  const home = async () => (await client.rpc("my_project")).data as unknown as MyProject;
  return { projectId, employeeId, client, home };
}

describe("the projects overview", () => {
  it("gives each project's schedule, today, next date, attendance and people", async () => {
    const projectId = await addProjectRow("Overview");
    expect(await projectIn(projectId)).toMatchObject({
      weekdays: [], start_time: null, today: null, next: null, unrecorded: null, percent: null, people: 0,
    });

    await addScheduleRow(projectId, addDays(today(), -2), everyDay, "09:30");
    const asha = await addEmployeeRow(projectId, "Asha");
    const ben = await addEmployeeRow(projectId, "Ben");
    await addEmployeeRow(projectId, "Gone", { archived: "2026-02-01T00:00:00Z" });
    await tick(await addMeetingRow(projectId, addDays(today(), -2), { time: "09:30" }), asha);
    // Older than 30 days, so it does not count.
    await addMeetingRow(projectId, addDays(today(), -30));
    expect(await projectIn(projectId)).toMatchObject({
      weekdays: everyDay, start_time: "09:30", day: today(), percent: 50, people: 2,
      today: { status: "not_started", start_time: "09:30", meeting_id: null, attended: 0, expected: 2 },
      next: { day: addDays(today(), 1), start_time: "09:30" },
      unrecorded: addDays(today(), -1),
    });

    const { data: id } = await api.rpc("save_scheduled_meeting", { p_project_id: projectId, p_date: today() });
    await tick(id!, asha);
    await tick(id!, ben);
    const row = await projectIn(projectId);
    expect(row).toMatchObject({ percent: 75, today: { status: "in_progress", meeting_id: id, attended: 2, expected: 2 } });
    const { data: report } = await api.rpc("attendance_report", {
      p_project_id: projectId, p_period: "custom", p_from: addDays(today(), -29), p_to: today(),
    });
    expect((report as unknown as AttendanceReport).figures.percent).toBe(row.percent);
  });

  it("shows tomorrow, not today, for a meeting moved to tomorrow", async () => {
    const projectId = await addProjectRow("Moved");
    await addScheduleRow(projectId, today(), everyDay, "09:30");
    const { data: id } = await api.rpc("save_scheduled_meeting", { p_project_id: projectId, p_date: today() });
    await sql("update public.meetings set meeting_date = meeting_date + 1 where id = $1", [id]);
    expect((await projectIn(projectId)).today).toBeNull();
  });

  it("counts last week's reports, which fall due this week", async () => {
    const projectId = await addProjectRow("Reports due");
    const [{ monday }] = await sql<{ monday: string }>(
      "select date_trunc('week', now() at time zone 'Asia/Kolkata')::date::text as monday",
    );
    const lastWeek = addDays(monday, -7);
    await sql("update public.projects set reports_from = '2020-01-01', report_due_weekday = 7 where id = $1", [projectId]);
    const writer = await addEmployeeRow(projectId, "Writer", { start: "2026-01-01" });
    await addEmployeeRow(projectId, "Other", { start: "2026-01-01" });
    // Joined part-way through that week, so theirs is optional.
    await addEmployeeRow(projectId, "New", { start: addDays(lastWeek, 2) });
    const counts = { week_start: lastWeek, due_on: addDays(monday, 6), expected: 2, submitted: 0, missing: 0 };
    expect((await projectIn(projectId)).reports).toEqual(counts);

    await sql(
      `insert into public.weekly_reports (employee_id, week_start, done, status, submitted_at, due_on, late)
       values ($1, $2, 'x', 'submitted', now(), $3, false)`,
      [writer, lastWeek, addDays(monday, 6)],
    );
    expect((await projectIn(projectId)).reports).toEqual({ ...counts, submitted: 1 });
    await sql("update public.projects set weekly_reports = false where id = $1", [projectId]);
    expect((await projectIn(projectId)).reports).toBeNull();
  });

  it("keeps archived projects apart, and finds one project by its id", async () => {
    const projectId = await addProjectRow("Put away");
    await addScheduleRow(projectId, "2026-12-01", everyDay, "09:30");
    await sql("update public.projects set archived = true where id = $1", [projectId]);
    const ids = ({ projects }: Overview) => projects.map(({ id }) => id);
    expect(ids(await overview())).not.toContain(projectId);
    expect(ids(await overview(api, { p_archived: true }))).toContain(projectId);
    const one = await overview(api, { p_project_id: projectId });
    expect(ids(one)).toEqual([projectId]);
    expect(one.projects[0]).toMatchObject({ today: null, next: null, unrecorded: null, reports: null });
  });

  it("counts who is waiting, and admin requests only for the super admin", async () => {
    const superAdmin = apiClient(await ensureSuperAdmin());
    const before = await overview(superAdmin);
    const projectId = await addProjectRow("Joinable");
    await apiClient(await createUserWithRole("pending")).rpc("submit_employee_request", { p_full_name: "Joiner", p_project_id: projectId });
    await apiClient(await createUserWithRole("pending")).rpc("submit_access_request", {
      p_full_name: "Asker", p_organisation: "Example", p_reason: "Because",
    });
    // Signed in, but has not asked for anything.
    await createUserWithRole("pending");
    const after = await overview(superAdmin);
    expect(after.employee_requests - before.employee_requests).toBe(1);
    expect(after.admin_requests - before.admin_requests).toBe(1);
    expect(await overview()).toMatchObject({ employee_requests: after.employee_requests, admin_requests: 0 });
  });

  it("gives nothing to anyone who is not an admin", async () => {
    const projectId = await addProjectRow("Closed");
    const { client } = await withEmployee();
    const outsiders = [client, apiClient()];
    for (const role of ["pending", "rejected", "revoked"] as const) outsiders.push(apiClient(await createUserWithRole(role)));
    for (const outsider of outsiders) {
      for (const params of [{}, { p_archived: true }, { p_project_id: projectId }]) {
        expect((await outsider.rpc("projects_overview", params)).data).toBeNull();
      }
    }
  });
});

describe("the register", () => {
  const registerOf = async (id: string) => (await api.rpc("project_register", { p_project_id: id })).data as unknown as Register;

  it("marks attended, missed and not expected, oldest meeting first", async () => {
    const projectId = await addProjectRow("Marks", { threshold: 60 });
    const asha = await addEmployeeRow(projectId, "Asha");
    const late = await addEmployeeRow(projectId, "Late Joiner", { start: "2026-11-03" });
    await addEmployeeRow(projectId, "Left", { archived: "2026-11-02T10:00:00Z" });
    await addEmployeeRow(projectId, "Long Gone", { archived: "2026-02-01T00:00:00Z" });
    const second = await addMeetingRow(projectId, "2026-11-03");
    // Only a scheduled date can be cancelled. This one is a Wednesday.
    await addScheduleRow(projectId, "2026-11-04", [3], "09:00");
    await addMeetingRow(projectId, "2026-11-04", { cancelled: "Holiday" });
    await addMeetingRow(projectId, "2026-11-05");
    await tick(await addMeetingRow(projectId, "2026-11-02"), asha);
    await tick(second, late);
    const { meetings, people, threshold } = await registerOf(projectId);
    expect(threshold).toBe(60);
    expect(meetings.map(({ day, cancelled }) => [day, cancelled])).toEqual([
      ["2026-11-02", false], ["2026-11-03", false], ["2026-11-04", true], ["2026-11-05", false],
    ]);
    const rows = Object.fromEntries(people.map(({ full_name, marks, percent, low }) => [full_name, { marks, percent, low }]));
    expect(rows).toEqual({
      Asha: { marks: ["attended", "missed", "not_expected", "missed"], percent: 33.3, low: true },
      "Late Joiner": { marks: ["not_expected", "attended", "not_expected", "missed"], percent: 50, low: true },
      Left: { marks: ["missed", "not_expected", "not_expected", "not_expected"], percent: 0, low: true },
    });

    // The same rates as the reports.
    const { data } = await api.rpc("attendance_report", { p_project_id: projectId });
    for (const { full_name, percent } of (data as unknown as AttendanceReport).employees) expect(rows[full_name]?.percent).toBe(percent);
  });

  it("keeps to the latest 12, and leaves out one still being recorded", async () => {
    const projectId = await addProjectRow("Twelve");
    await addEmployeeRow(projectId, "Asha");
    for (let back = 1; back <= 13; back += 1) await addMeetingRow(projectId, addDays(today(), -back));
    const now = await addMeetingRow(projectId, today());
    await addMeetingRow(projectId, addDays(today(), 1));
    const days = async () => (await registerOf(projectId)).meetings.map(({ day }) => day);
    expect(await days()).toEqual(Array.from({ length: 12 }, (_, index) => addDays(today(), index - 12)));
    await sql("update public.meetings set finished_at = now() where id = $1", [now]);
    expect((await days()).at(-1)).toBe(today());
  });

  it("shows an employee only their own row, and gives nothing to anyone else", async () => {
    const { projectId, employeeId, client } = await withEmployee();
    const colleague = await addEmployeeRow(projectId, "Hidden Colleague");
    await tick(await addMeetingRow(projectId, "2026-11-02", { name: "Hidden name" }), colleague);
    const { data } = await client.rpc("my_register");
    expect((data as unknown as Register).people).toMatchObject([{ id: employeeId, marks: ["missed"] }]);
    expect(JSON.stringify(data)).not.toContain("Hidden");
    expect((await client.rpc("project_register", { p_project_id: projectId })).data).toBeNull();
    expect((await api.rpc("my_register")).data).toBeNull();
    for (const role of ["pending", "rejected", "revoked"] as const) {
      const outsider = apiClient(await createUserWithRole(role));
      expect((await outsider.rpc("project_register", { p_project_id: projectId })).data).toBeNull();
      expect((await outsider.rpc("my_register")).data).toBeNull();
    }
  });
});

describe("an employee's project", () => {
  it("shows its schedule and how today's meeting stands for them", async () => {
    const { projectId, employeeId, home } = await withEmployee();
    await sql("update public.projects set description = 'Evening batch' where id = $1", [projectId]);
    await addScheduleRow(projectId, today(), everyDay, "18:00");
    const colleague = await addEmployeeRow(projectId, "Hidden Colleague");
    const next = { day: addDays(today(), 1), start_time: "18:00" };
    const expected = { description: "Evening batch", day: today(), weekdays: everyDay, start_time: "18:00", next };
    const at = (status: string) => ({ ...expected, today: [{ start_time: "18:00", status }] });
    expect(await home()).toEqual(at("not_started"));

    const { data: id } = await api.rpc("save_scheduled_meeting", { p_project_id: projectId, p_date: today() });
    await tick(id!, colleague);
    expect(await home()).toEqual(at("in_progress"));
    await sql("update public.meetings set finished_at = now() where id = $1", [id]);
    expect(await home()).toEqual(at("missed"));
    await tick(id!, employeeId);
    expect(await home()).toEqual(at("attended"));
  });

  it("leaves out a meeting before they start, and is empty without a schedule", async () => {
    const { projectId, home } = await withEmployee(addDays(today(), 1));
    expect(await home()).toMatchObject({ weekdays: [], today: [], next: null });
    await addMeetingRow(projectId, today());
    expect((await home()).today).toEqual([]);
  });

  it("is theirs alone", async () => {
    const { employeeId, client } = await withEmployee();
    expect((await client.rpc("my_project")).data).not.toBeNull();
    await sql("update public.employees set status = 'archived' where id = $1", [employeeId]);
    expect((await client.rpc("my_project")).data).toBeNull();
    expect((await api.rpc("my_project")).data).toBeNull();
    expect((await apiClient().rpc("my_project")).data).toBeNull();
  });
});
