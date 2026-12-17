import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { MyAttendance } from "@/lib/report";
import { addEmployeeRow, addMeetingRow, addProjectRow, createManager, tick, uniqueCode } from "../helpers/project-data";
import {
  apiClient, createAuthUser, createUserWithRole, db, ensureSuperAdmin, roleOf, sql, uniqueEmail,
} from "../helpers/supabase";

let adminId: string;
let projectId: string;
beforeAll(async () => {
  adminId = await createManager();
  projectId = await addProjectRow("Account test project");
});
afterAll(() => db.end());

const linkedAccount = async (employeeId: string) =>
  (await sql<{ profile_id: string | null }>("select profile_id from public.employees where id = $1", [employeeId]))[0].profile_id;

/** What the auth server does each time someone signs in again. */
const signInAgain = (userId: string) =>
  sql("update auth.identities set last_sign_in_at = now() where user_id = $1", [userId]);

async function addSignedInEmployee(name = "Signed In", project = projectId) {
  const email = uniqueEmail("staff");
  const employeeId = await addEmployeeRow(project, name, { email });
  return { email, employeeId, userId: await createAuthUser(email) };
}

describe("linking an account to a pre-added employee", () => {
  it("happens at first sign-in, ignoring case, with no request", async () => {
    const email = uniqueEmail("MiXeD");
    const employeeId = await addEmployeeRow(projectId, "First Time", { email });
    const userId = await createAuthUser(email.toUpperCase());
    expect(await roleOf(userId)).toBe("employee");
    expect(await linkedAccount(employeeId)).toBe(userId);
    const log = await sql("select action from public.audit_log where entity_id = any ($1) order by id", [[employeeId, userId]]);
    expect(log.map((entry) => entry.action)).toEqual(["employee.created", "employee.linked"]);
  });

  it("happens at once when an admin adds the email of someone already waiting, or rejected as an admin", async () => {
    for (const role of ["pending", "rejected"] as const) {
      const userId = await createUserWithRole(role);
      const [{ email }] = await sql("select email from public.profiles where id = $1", [userId]);
      const employeeId = await addEmployeeRow(projectId, "Added Later");
      await apiClient(adminId).from("employees").update({ email }).eq("id", employeeId);
      expect(await roleOf(userId)).toBe("employee");
      expect(await linkedAccount(employeeId)).toBe(userId);
    }
  });

  it("needs an email that Google verified", async () => {
    for (const options of [{ emailVerified: false }, { confirmed: false }, { provider: "email" }, { password: "x" }]) {
      const email = uniqueEmail("unverified");
      const employeeId = await addEmployeeRow(projectId, "Unverified", { email });
      const userId = await createAuthUser(email, { ...options, userMetadata: { email, email_verified: true } });
      expect(await roleOf(userId)).toBeUndefined();
      expect(await linkedAccount(employeeId)).toBeNull();
    }
  });

  it("ends if Google stops vouching for the email", async () => {
    const { userId, employeeId } = await addSignedInEmployee();
    await sql(
      `update auth.identities set identity_data = jsonb_set(identity_data, '{email}', '"other@example.com"') where user_id = $1`,
      [userId],
    );
    expect(await roleOf(userId)).toBe("pending");
    expect(await linkedAccount(employeeId)).toBeNull();
  });

  it("never replaces admin access, and says so on the employee page", async () => {
    const [{ email }] = await sql("select email from public.profiles where id = $1", [adminId]);
    const employeeId = await addEmployeeRow(projectId, "Also Admin", { email });
    await signInAgain(adminId);
    expect(await roleOf(adminId)).toBe("admin");
    expect(await linkedAccount(employeeId)).toBeNull();
    expect((await apiClient(adminId).rpc("employee_sign_in", { p_employee_id: employeeId })).data).toBe("admin");

    const superAdminId = await ensureSuperAdmin();
    const [superAdmin] = await sql("select email from public.profiles where id = $1", [superAdminId]);
    const clash = await addEmployeeRow(projectId, "Super", { email: superAdmin.email });
    await signInAgain(superAdminId);
    expect(await roleOf(superAdminId)).toBe("super_admin");
    await sql("delete from public.employees where id = any ($1)", [[employeeId, clash]]);
  });

  it("does not undo a revoked admin", async () => {
    const userId = await createUserWithRole("revoked");
    const [{ email }] = await sql("select email from public.profiles where id = $1", [userId]);
    const employeeId = await addEmployeeRow(projectId, "Revoked", { email });
    await signInAgain(userId);
    expect(await roleOf(userId)).toBe("revoked");
    expect((await apiClient(adminId).rpc("employee_sign_in", { p_employee_id: employeeId })).data).toBe("revoked");
  });

  it("works when the person signs in while an admin is still adding them", async () => {
    const email = uniqueEmail("race");
    const client = await db.connect();
    await client.query("begin");
    const { rows } = await client.query(
      "insert into public.employees (project_id, full_name, email) values ($1, 'Race', $2) returning id",
      [projectId, email],
    );
    const signingIn = createAuthUser(email);
    await new Promise((done) => setTimeout(done, 300));
    await client.query("commit");
    client.release();
    const userId = await signingIn;
    expect(await roleOf(userId)).toBe("employee");
    expect(await linkedAccount(rows[0].id)).toBe(userId);
  });

  it.each([
    ["their email changes", { email: "someone.else@example.com" }],
    ["their email is removed", { email: null }],
    ["they are archived", { status: "archived" as const }],
  ])("ends at the next request when %s", async (_reason, change) => {
    const { userId, employeeId } = await addSignedInEmployee();
    const api = apiClient(userId);
    expect((await api.rpc("my_account")).data).not.toBeNull();
    const { error } = await apiClient(adminId).from("employees").update(change).eq("id", employeeId);
    expect(error).toBeNull();
    expect((await api.rpc("my_account")).data).toBeNull();
    expect((await api.rpc("my_attendance")).data).toBeNull();
    expect(await roleOf(userId)).toBe("pending");
    expect(await linkedAccount(employeeId)).toBeNull();
    await sql("update public.employees set email = null where id = $1", [employeeId]);
  });

  it("ends when the employee is deleted, and comes back when they are restored", async () => {
    const { userId, employeeId } = await addSignedInEmployee();
    const api = apiClient(adminId);
    await api.from("employees").update({ status: "archived" }).eq("id", employeeId);
    await api.from("employees").update({ status: "active" }).eq("id", employeeId);
    expect(await roleOf(userId)).toBe("employee");
    await apiClient(await ensureSuperAdmin()).from("employees").delete().eq("id", employeeId);
    expect(await roleOf(userId)).toBe("pending");
  });
});

describe("employee emails", () => {
  it("are stored in lower case and unique among active employees only", async () => {
    const api = apiClient(adminId);
    const email = uniqueEmail("unique");
    const first = await addEmployeeRow(projectId, "First", { email: `  ${email.toUpperCase()} ` });
    const second = await addEmployeeRow(projectId, "Second");
    expect((await sql("select email from public.employees where id = $1", [first]))[0].email).toBe(email);
    const clash = await api.from("employees").update({ email: email.toUpperCase() }).eq("id", second);
    expect(clash.error).toMatchObject({ code: "23505", message: expect.stringContaining("employees_active_email_key") });

    await api.from("employees").update({ status: "archived" }).eq("id", first);
    expect((await api.from("employees").update({ email }).eq("id", second)).error).toBeNull();
    expect((await api.from("employees").update({ status: "active" }).eq("id", first)).error?.code).toBe("23505");
  });

  it("cannot be used to set the linked account by hand", async () => {
    const employeeId = await addEmployeeRow(projectId, "By Hand");
    const { error } = await apiClient(adminId).from("employees").update({ profile_id: adminId }).eq("id", employeeId);
    expect(error?.code).toBe("42501");
  });
});

describe("a signed-in employee", () => {
  let me: Awaited<ReturnType<typeof addSignedInEmployee>>;
  let colleague: string;
  let meetings: string[];
  const asMe = () => apiClient(me.userId);

  beforeAll(async () => {
    const project = await addProjectRow("My project", { threshold: 80 });
    me = await addSignedInEmployee("Own Name", project);
    await sql("update public.employees set notes = 'private note', phone = '12345', start_date = '2026-11-02' where id = $1", [me.employeeId]);
    colleague = await addEmployeeRow(project, "Colleague Name");
    meetings = [
      await addMeetingRow(project, "2026-10-26", { name: "Before I joined" }),
      await addMeetingRow(project, "2026-11-02", { name: "Kickoff", notes: "secret notes" }),
      await addMeetingRow(project, "2026-11-09", { notes: "more secret notes" }),
    ];
    await tick(meetings[0], colleague);
    await tick(meetings[1], me.employeeId);
    await tick(meetings[2], colleague);
  });

  it("reads only their own record and their own project's name", async () => {
    expect((await asMe().rpc("my_account")).data).toEqual({
      id: me.employeeId, full_name: "Own Name", employee_id: null, email: me.email,
      start_date: "2026-11-02", project_id: expect.any(String), project_name: "My project", timezone: "Asia/Kolkata", share_reports: false,
    });
  });

  it("reads only their own attendance, without notes or anyone else's name", async () => {
    const { data } = await asMe().rpc("my_attendance");
    const report = data as unknown as MyAttendance;
    expect(report.employees).toHaveLength(1);
    expect(report.employees[0]).toMatchObject({ id: me.employeeId, expected: 2, attended: 1, missed: 1, percent: 50 });
    expect(report.meetings.map((meeting) => meeting && meeting.meeting_date)).toEqual([null, "2026-11-02", "2026-11-09"]);
    expect(report.weeks.map(({ key, percent }) => [key, percent])).toEqual([["2026-11-02", 100], ["2026-11-09", 0]]);
    const text = JSON.stringify(data);
    for (const hidden of ["secret", "private note", "Colleague", "Before I joined"]) expect(text).not.toContain(hidden);
  });

  it("agrees with the report admins see", async () => {
    const { data } = await apiClient(adminId).rpc("attendance_report", { p_employee_id: me.employeeId });
    const mine = (await asMe().rpc("my_attendance")).data as unknown as MyAttendance;
    const theirs = (data as unknown as MyAttendance).employees.find(({ id }) => id === me.employeeId)!;
    expect(mine.employees[0]).toMatchObject({ expected: theirs.expected, attended: theirs.attended, percent: theirs.percent });
  });

  it("gets nothing from any table except their own profile", async () => {
    const api = asMe();
    for (const table of ["projects", "project_schedules", "employees", "meetings", "attendance", "audit_log", "employee_requests"] as const) {
      expect((await api.from(table).select("*")).data, table).toEqual([]);
    }
    expect((await api.from("profiles").select("id")).data).toEqual([{ id: me.userId }]);
  });

  it("gets nothing from any admin function", async () => {
    const api = asMe();
    expect((await api.rpc("attendance_report")).data).toBeNull();
    expect((await api.rpc("attendance_report", { p_employee_id: me.employeeId })).data).toBeNull();
    expect((await api.rpc("meeting_checklist", { p_meeting_id: meetings[1] })).data).toBeNull();
    expect((await api.rpc("today_meetings")).data).toEqual([]);
    expect((await api.rpc("projects_overview")).data).toBeNull();
    expect((await api.rpc("projects_overview", { p_project_id: projectId })).data).toBeNull();
    expect((await api.rpc("projects_to_join")).data).toEqual([]);
    const refused = await Promise.all([
      api.rpc("set_attended", { p_meeting_id: meetings[2], p_employee_id: me.employeeId, p_attended: true }),
      api.rpc("mark_everyone_attended", { p_meeting_id: meetings[2] }),
      api.rpc("save_meeting_notes", { p_meeting_id: meetings[1], p_notes: "x", p_version: 1 }),
      api.rpc("save_project", { p_name: "x", p_timezone: "Asia/Kolkata", p_threshold: 75, p_weekdays: [] }),
      api.rpc("save_scheduled_meeting", { p_project_id: projectId, p_date: "2026-11-02" }),
      api.rpc("employee_sign_in", { p_employee_id: me.employeeId }),
      api.rpc("approve_employee_request", { p_profile_id: me.userId, p_full_name: "x", p_project_id: projectId }),
      api.rpc("reject_employee_request", { p_profile_id: me.userId }),
      api.rpc("decide_access", { p_profile_id: me.userId, p_decision: "approve" }),
      api.rpc("submit_access_request", { p_full_name: "x", p_organisation: "x", p_reason: "x" }),
      api.rpc("submit_employee_request", { p_full_name: "x", p_project_id: projectId }),
    ]);
    // There is no such request, so the two about requests say that instead.
    for (const { error } of refused) expect(["42501", "P0002"]).toContain(error?.code);
  });

  it("can change their own name and nothing else", async () => {
    const api = asMe();
    const before = (await sql("select * from public.employees where id = $1", [me.employeeId]))[0];
    for (const change of [
      { full_name: "Direct" }, { project_id: projectId }, { employee_id: uniqueCode() },
      { start_date: "2026-12-01" }, { status: "archived" as const }, { email: "x@example.com" },
    ]) {
      // Columns an admin may edit change no rows. The project is closed to everyone.
      const { data, error } = await api.from("employees").update(change).eq("id", me.employeeId).select("id");
      expect(error ? error.code : data).toEqual("project_id" in change ? "42501" : []);
    }
    expect((await api.rpc("set_my_name", { p_full_name: "  New Name " })).error).toBeNull();
    const after = (await sql("select * from public.employees where id = $1", [me.employeeId]))[0];
    expect(after).toEqual({ ...before, full_name: "New Name", updated_at: after.updated_at });
    for (const name of [" ", "x".repeat(121)]) {
      expect((await api.rpc("set_my_name", { p_full_name: name })).error?.code).toBe("23514");
    }
    const [entry] = await sql("select action, actor_id from public.audit_log where entity_id = $1 order by id desc limit 1", [me.employeeId]);
    expect(entry).toEqual({ action: "employee.edited", actor_id: me.userId });
  });

  it("no one else can use the employee functions", async () => {
    for (const userId of [adminId, await createUserWithRole("pending")]) {
      const api = apiClient(userId);
      expect((await api.rpc("my_account")).data).toBeNull();
      expect((await api.rpc("my_attendance")).data).toBeNull();
      expect((await api.rpc("my_project")).data).toBeNull();
      expect((await api.rpc("set_my_name", { p_full_name: "x" })).error?.code).toBe("42501");
    }
  });
});

describe("asking to be added", () => {
  const ask = (userId: string, project = projectId) =>
    apiClient(userId).rpc("submit_employee_request", { p_full_name: "Asha Example", p_project_id: project, p_employee_id: " " });

  it("shows active project names only to people who are waiting", async () => {
    const archived = await addProjectRow("Closed project");
    await sql("update public.projects set archived = true where id = $1", [archived]);
    const pending = await createUserWithRole("pending");
    const { data } = await apiClient(pending).rpc("projects_to_join");
    expect(data).toContainEqual({ id: projectId, name: "Account test project" });
    expect(data!.map(({ id }) => id)).not.toContain(archived);
    expect((await ask(pending, archived)).error?.code).toBe("22023");
    expect((await apiClient(await createUserWithRole("rejected")).rpc("projects_to_join")).data).toEqual([]);
  });

  it("allows one open request, with the email from the verified account", async () => {
    const userId = await createUserWithRole("pending");
    expect((await ask(userId)).error).toBeNull();
    expect((await ask(userId)).status).toBe(409);
    const { data } = await apiClient(adminId).from("employee_requests").select("email, employee_id, status").eq("profile_id", userId);
    const [{ email }] = await sql("select email from public.profiles where id = $1", [userId]);
    expect(data).toEqual([{ email, employee_id: null, status: "open" }]);
    const other = await createUserWithRole("pending");
    expect((await apiClient(other).from("employee_requests").select("*")).data).toEqual([]);
    const direct = await apiClient(userId).from("employee_requests").update({ email: "x@example.com" }).eq("profile_id", userId);
    expect(direct.error?.code).toBe("42501");
  });

  it("approval creates the linked employee with the admin's corrections, starting today", async () => {
    const project = await addProjectRow("Joined project");
    const yesterday = await addMeetingRow(project, "2026-01-05");
    const userId = await createUserWithRole("pending");
    await ask(userId);
    const id = uniqueCode();
    const { data: employeeId, error } = await apiClient(adminId).rpc("approve_employee_request", {
      p_profile_id: userId, p_full_name: "Asha Corrected", p_project_id: project, p_employee_id: id,
    });
    expect(error).toBeNull();
    expect(await roleOf(userId)).toBe("employee");
    const [row] = await sql(
      `select full_name, employee_id, project_id, profile_id,
         start_date = (now() at time zone 'Asia/Kolkata')::date as today from public.employees where id = $1`,
      [employeeId],
    );
    expect(row).toEqual({ full_name: "Asha Corrected", employee_id: id, project_id: project, profile_id: userId, today: true });
    expect(await sql("select 1 from public.employee_requests where profile_id = $1", [userId])).toEqual([]);
    const log = await sql("select action, actor_id from public.audit_log where entity_id = $1 order by id", [employeeId]);
    expect(log.map((entry) => entry.action)).toEqual(["employee.created", "employee.linked", "employee_request.approved"]);
    expect(log[2].actor_id).toBe(adminId);

    const attendance = async () =>
      ((await apiClient(userId).rpc("my_attendance")).data as unknown as MyAttendance).employees[0].missed;
    expect(await attendance()).toBe(0);
    await apiClient(adminId).from("employees").update({ start_date: "2026-01-01" }).eq("id", employeeId!);
    expect(await attendance()).toBe(1);
    expect(yesterday).toBeTruthy();
    const again = await apiClient(adminId).rpc("approve_employee_request", { p_profile_id: userId, p_full_name: "x", p_project_id: project });
    expect(again.error?.code).toBe("P0002");
  });

  it("a clashing employee ID stops the approval and keeps the request", async () => {
    const taken = uniqueCode();
    await addEmployeeRow(projectId, "Has ID", { code: taken });
    const userId = await createUserWithRole("pending");
    await ask(userId);
    const { error } = await apiClient(adminId).rpc("approve_employee_request", {
      p_profile_id: userId, p_full_name: "x", p_project_id: projectId, p_employee_id: taken.toLowerCase(),
    });
    expect(error?.code).toBe("23505");
    expect(await roleOf(userId)).toBe("pending");
    expect(await sql("select status from public.employee_requests where profile_id = $1", [userId])).toEqual([{ status: "open" }]);
  });

  it("a rejected person sees the reason and can ask again", async () => {
    const userId = await createUserWithRole("pending");
    await ask(userId);
    await apiClient(adminId).rpc("reject_employee_request", { p_profile_id: userId, p_reason: "Wrong project" });
    const { data } = await apiClient(userId).from("employee_requests").select("status, reject_reason");
    expect(data).toEqual([{ status: "rejected", reject_reason: "Wrong project" }]);
    expect(await roleOf(userId)).toBe("pending");
    const [entry] = await sql("select action, actor_id, before, after from public.audit_log where entity_id = $1", [userId]);
    expect(entry).toEqual({ action: "employee_request.rejected", actor_id: adminId, before: null, after: null });
    for (let i = 0; i < 4; i += 1) {
      expect((await ask(userId)).error).toBeNull();
      await apiClient(adminId).rpc("reject_employee_request", { p_profile_id: userId });
    }
    expect((await ask(userId)).status).toBe(429);
  });

  it("closes when the person is linked or becomes an admin some other way", async () => {
    const linked = await createUserWithRole("pending");
    await ask(linked);
    const [{ email }] = await sql("select email from public.profiles where id = $1", [linked]);
    await addEmployeeRow(projectId, "Listed", { email });
    const promoted = await createUserWithRole("pending");
    await ask(promoted);
    await apiClient(await ensureSuperAdmin()).rpc("decide_access", { p_profile_id: promoted, p_decision: "approve" });
    expect(await sql("select 1 from public.employee_requests where profile_id = any ($1)", [[linked, promoted]])).toEqual([]);
  });
});
