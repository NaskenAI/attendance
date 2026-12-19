import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addEmployeeRow, addMeetingRow, addProjectRow, addScheduleRow, giveAccess, tick, uniqueCode } from "../helpers/project-data";
import { apiClient, createAuthUser, createUserWithRole, db, ensureSuperAdmin, roleOf, sql, uniqueEmail } from "../helpers/supabase";

let superAdmin: string;
let projectId: string;
let otherProject: string;
afterAll(() => db.end());

beforeAll(async () => {
  superAdmin = await ensureSuperAdmin();
  projectId = await addProjectRow("Own");
  otherProject = await addProjectRow("Other");
});

const asSuper = () => apiClient(superAdmin);
const levels = (id: string) => sql("select project_id, level::text from public.project_access where profile_id = $1", [id]);
const record = async (id: string) =>
  (await sql<{ status: string; profile_id: string | null; project_id: string; email: string; full_name: string; employee_id: string | null; start: string }>(
    "select status::text, profile_id, project_id, email, full_name, employee_id, start_date::text as start from public.employees where id = $1",
    [id],
  ))[0];
const emailOf = async (id: string) => (await sql<{ email: string }>("select email from public.profiles where id = $1", [id]))[0].email;
const audit = async (id: string) =>
  (await sql<{ action: string }>("select action from public.audit_log where entity_id = $1 and actor_id = $2 order by id", [id, superAdmin])).map(({ action }) => action);

/** Someone who signed in and is on the project, as its tech lead if there is a level. */
async function addPerson(level?: "view" | "manage", project = projectId) {
  const email = uniqueEmail("lead");
  const employeeId = await addEmployeeRow(project, "Lee Lead", { email });
  const id = await createAuthUser(email);
  if (level) await giveAccess(id, project, level);
  return { id, employeeId, email, api: apiClient(id) };
}

async function addReport(employeeId: string) {
  const [row] = await sql<{ id: string }>(
    `insert into public.weekly_reports (employee_id, week_start, done, status, submitted_at, due_on, late)
     values ($1, '2026-11-30', 'Work', 'submitted', now(), '2026-12-07', false) returning id`,
    [employeeId],
  );
  return row.id;
}

describe("making an admin an employee", () => {
  const make = (id: string, options: object = {}) =>
    asSuper().rpc("make_employee", { p_profile_id: id, p_project_id: projectId, p_full_name: " Ada Admin ", ...options });

  it("takes all their access, adds and links their record, and logs it", async () => {
    const admin = await createUserWithRole("admin");
    await giveAccess(admin, projectId);
    await giveAccess(admin, otherProject, "view");
    const code = uniqueCode();
    const { data, error } = await make(admin, { p_employee_id: code, p_start_date: "2026-12-01" });
    expect(error).toBeNull();
    expect(await roleOf(admin)).toBe("employee");
    expect(await levels(admin)).toEqual([]);
    expect(await record(data!)).toEqual({
      status: "active", profile_id: admin, project_id: projectId, email: await emailOf(admin), full_name: "Ada Admin", employee_id: code, start: "2026-12-01",
    });
    expect(await audit(admin)).toEqual(["access.removed", "access.removed", "admin.made_employee"]);

    const api = apiClient(admin);
    expect((await api.from("projects").select("id")).data).toEqual([]);
    expect((await api.from("employees").select("id")).data).toEqual([]);
    expect((await api.rpc("projects_overview")).data).toBeNull();
    expect((await api.rpc("my_account")).data).toMatchObject({ full_name: "Ada Admin" });
    const { error: refused } = await api.rpc("set_attended", { p_meeting_id: await addMeetingRow(projectId, "2026-12-02"), p_employee_id: data!, p_attended: true });
    expect(refused?.code).toBe("42501");
  });

  it("can make them the tech lead at once", async () => {
    const admin = await createUserWithRole("admin");
    await giveAccess(admin, otherProject);
    expect((await make(admin, { p_level: "view" })).error).toBeNull();
    expect(await levels(admin)).toEqual([{ project_id: projectId, level: "view" }]);
    expect((await apiClient(admin).from("projects").select("id")).data).toEqual([{ id: projectId }]);
  });

  it("changes nothing when any part fails", async () => {
    const admin = await createUserWithRole("admin");
    await giveAccess(admin, projectId);
    const code = uniqueCode();
    await addEmployeeRow(projectId, "Has the ID", { code });
    const archived = await addProjectRow("Archived");
    await sql("update public.projects set archived = true where id = $1", [archived]);
    expect((await make(admin, { p_employee_id: code })).error?.code).toBe("23505");
    expect((await make(admin, { p_project_id: archived })).error?.code).toBe("22023");
    await sql("update auth.identities set identity_data = identity_data || '{\"email_verified\": false}' where user_id = $1", [admin]);
    expect((await make(admin)).error?.code).toBe("22023");
    expect(await roleOf(admin)).toBe("admin");
    expect(await levels(admin)).toEqual([{ project_id: projectId, level: "manage" }]);
    expect(await sql("select 1 from public.employees where email = $1", [await emailOf(admin)])).toEqual([]);
  });

  it("uses the record of an admin who was also listed as an employee", async () => {
    const admin = await createUserWithRole("admin");
    const listed = await addEmployeeRow(projectId, "Listed", { email: await emailOf(admin), start: "2026-11-01" });
    expect((await record(listed)).profile_id).toBeNull();
    expect((await make(admin)).data).toBe(listed);
    expect(await record(listed)).toMatchObject({ profile_id: admin, start: "2026-11-01", full_name: "Ada Admin" });
  });

  it("is only for admins, and only by the super admin", async () => {
    for (const role of ["pending", "employee", "revoked", "rejected"] as const) {
      expect((await make(await createUserWithRole(role))).error?.code).toBe("22023");
    }
    expect((await make(superAdmin)).error?.code).toBe("22023");
    const [manager, target] = [await createUserWithRole("admin"), await createUserWithRole("admin")];
    await giveAccess(manager, projectId);
    const { error } = await apiClient(manager).rpc("make_employee", { p_profile_id: target, p_project_id: projectId, p_full_name: "X" });
    expect(error?.code).toBe("42501");
  });
});

describe("making an employee an admin", () => {
  it("archives and unlinks their record with everything in it, and gives no access", async () => {
    const person = await addPerson("manage");
    const meeting = await addMeetingRow(projectId, "2026-12-03");
    await tick(meeting, person.employeeId);
    const report = await addReport(person.employeeId);

    expect((await asSuper().rpc("make_admin", { p_employee_id: person.employeeId })).error).toBeNull();
    expect(await roleOf(person.id)).toBe("admin");
    expect(await levels(person.id)).toEqual([]);
    expect(await record(person.employeeId)).toMatchObject({ status: "archived", profile_id: null, email: person.email });
    expect(await sql("select 1 from public.attendance where employee_id = $1", [person.employeeId])).toHaveLength(1);
    expect(await sql("select id from public.weekly_reports where employee_id = $1", [person.employeeId])).toEqual([{ id: report }]);
    expect((await person.api.from("projects").select("id")).data).toEqual([]);
    expect((await person.api.rpc("my_account")).data).toBeNull();
    expect(await audit(person.id)).toEqual(["access.removed", "employee.made_admin"]);
    expect(await audit(person.employeeId)).toEqual(["employee.unlinked", "employee.archived"].toSorted());
  });

  it("goes both ways, back to the same record", async () => {
    const person = await addPerson();
    const meeting = await addMeetingRow(projectId, "2026-12-04");
    await tick(meeting, person.employeeId);
    await asSuper().rpc("make_admin", { p_employee_id: person.employeeId });
    const { data } = await asSuper().rpc("make_employee", { p_profile_id: person.id, p_project_id: projectId, p_full_name: "Lee Lead" });
    expect(data).toBe(person.employeeId);
    expect(await record(person.employeeId)).toMatchObject({ status: "active", profile_id: person.id });
    expect((await person.api.rpc("my_attendance", { p_period: "all" })).data).toMatchObject({ weeks: [{ attended: 1 }] });
    expect((await asSuper().rpc("make_admin", { p_employee_id: person.employeeId })).error).toBeNull();
    expect(await roleOf(person.id)).toBe("admin");
  });

  it("is only for employees who signed in, and only by the super admin", async () => {
    const waiting = await addEmployeeRow(projectId, "Never signed in", { email: uniqueEmail("waiting") });
    expect((await asSuper().rpc("make_admin", { p_employee_id: waiting })).error?.code).toBe("22023");
    const person = await addPerson();
    const manager = await createUserWithRole("admin");
    await giveAccess(manager, projectId);
    for (const api of [apiClient(manager), person.api]) {
      expect((await api.rpc("make_admin", { p_employee_id: person.employeeId })).error?.code).toBe("42501");
    }
  });
});

it("revoking an admin still locks them out, also as an employee", async () => {
  const admin = await createUserWithRole("admin");
  await giveAccess(admin, projectId);
  await asSuper().rpc("decide_access", { p_profile_id: admin, p_decision: "revoke" });
  const added = await addEmployeeRow(projectId, "Revoked", { email: await emailOf(admin) });
  expect(await roleOf(admin)).toBe("revoked");
  expect((await record(added)).profile_id).toBeNull();
  expect((await apiClient(admin).rpc("my_account")).data).toBeNull();
  expect((await apiClient(admin).from("projects").select("id")).data).toEqual([]);
});

describe("a tech lead's level", () => {
  const set = (id: string, project: string, level?: "view" | "manage") =>
    asSuper().rpc("set_project_access", { p_profile_id: id, p_project_id: project, p_level: level });

  it("is only for the project they are on: elsewhere the Owner can give View, never Edit", async () => {
    const person = await addPerson();
    expect((await set(person.id, projectId, "manage")).error).toBeNull();
    expect((await set(person.id, otherProject, "manage")).error?.code).toBe("22023");
    // Even a row that should not exist gives nothing.
    await giveAccess(person.id, otherProject);
    expect((await person.api.from("projects").select("id")).data).toEqual([{ id: projectId }]);
    expect((await person.api.from("projects").update({ name: "Taken" }).eq("id", otherProject).select("id")).data).toEqual([]);
    expect((await person.api.rpc("attendance_report", { p_project_id: otherProject })).data).toBeNull();
    expect((await set(person.id, projectId)).error).toBeNull();
    expect((await person.api.from("projects").select("id")).data).toEqual([]);
  });

  it("stays through ordinary changes to their record", async () => {
    const person = await addPerson("view");
    await asSuper().from("employees").update({ full_name: "New Name", phone: "12345" }).eq("id", person.employeeId);
    await person.api.rpc("set_my_name", { p_full_name: "Own Choice" });
    expect(await levels(person.id)).toEqual([{ project_id: projectId, level: "view" }]);
  });

  it.each([
    ["archived", "update public.employees set status = 'archived' where id = $1"],
    ["moved", `update public.employees set project_id = (select id from public.projects where name = 'Other' order by created_at desc limit 1) where id = $1`],
    ["given another email", "update public.employees set email = 'someone-else-' || id || '@example.com' where id = $1"],
    ["deleted", "delete from public.employees where id = $1"],
  ])("goes when they are %s, and does not come back", async (_, statement) => {
    const person = await addPerson("manage");
    await sql(statement, [person.employeeId]);
    expect(await levels(person.id)).toEqual([]);
    await sql("update public.employees set status = 'active', email = $2 where id = $1", [person.employeeId, person.email]);
    expect(await levels(person.id)).toEqual([]);
  });
});

describe("a tech lead who manages the project", () => {
  let lead: Awaited<ReturnType<typeof addPerson>>;
  let mate: Awaited<ReturnType<typeof addPerson>>;
  let meeting: string;
  beforeAll(async () => {
    lead = await addPerson("manage");
    mate = await addPerson();
    meeting = await addMeetingRow(projectId, "2026-12-07");
  });
  const marked = async () =>
    (await sql<{ employee_id: string }>("select employee_id from public.attendance where meeting_id = $1", [meeting])).map((row) => row.employee_id);

  it("takes attendance for teammates and never for themselves", async () => {
    const set = (employeeId: string, attended: boolean) =>
      lead.api.rpc("set_attended", { p_meeting_id: meeting, p_employee_id: employeeId, p_attended: attended });
    expect((await set(mate.employeeId, true)).error).toBeNull();
    expect((await set(lead.employeeId, true)).error?.code).toBe("42501");
    expect((await lead.api.from("attendance").insert({ meeting_id: meeting, employee_id: lead.employeeId } as never)).error?.code).toBe("42501");
    expect((await lead.api.rpc("mark_everyone_attended", { p_meeting_id: meeting })).error).toBeNull();
    expect(await marked()).toContain(mate.employeeId);
    expect(await marked()).not.toContain(lead.employeeId);

    await tick(meeting, lead.employeeId);
    expect((await set(lead.employeeId, false)).error?.code).toBe("42501");
    await lead.api.from("attendance").delete().eq("meeting_id", meeting);
    expect(await marked()).toEqual([lead.employeeId]);
  });

  it("cannot remove a meeting that counts for them, but can one that does not", async () => {
    const missed = await addMeetingRow(projectId, "2026-12-08");
    await addScheduleRow(projectId, "2026-12-09", [3], "09:00");
    const cancelled = await addMeetingRow(projectId, "2026-12-09", { cancelled: "Holiday" });
    const before = await addMeetingRow(projectId, "2025-12-09");
    for (const id of [meeting, missed]) expect((await lead.api.from("meetings").delete().eq("id", id)).error?.code).toBe("42501");
    expect((await lead.api.from("meetings").update({ meeting_date: "2025-01-01" }).eq("id", missed)).error?.code).toBe("42501");
    expect((await lead.api.from("meetings").update({ meeting_date: "2026-12-10", name: "Moved" }).eq("id", missed)).error).toBeNull();
    for (const id of [cancelled, before]) expect((await lead.api.from("meetings").delete().eq("id", id).select("id")).data).toHaveLength(1);
  });

  it("reopens a teammate's report and not their own", async () => {
    const [own, other] = [await addReport(lead.employeeId), await addReport(mate.employeeId)];
    expect((await lead.api.rpc("reopen_report", { p_report_id: own })).error?.code).toBe("42501");
    expect((await lead.api.rpc("reopen_report", { p_report_id: other })).error).toBeNull();
  });

  it("edits teammates but not their own record, and removes nobody", async () => {
    const update = (id: string, values: object) => lead.api.from("employees").update(values).eq("id", id).select("id");
    expect((await update(mate.employeeId, { full_name: "Mate", email: mate.email })).data).toHaveLength(1);
    for (const values of [{ full_name: "Me" }, { start_date: "2026-12-10" }, { status: "archived" }]) {
      const { data } = await update(lead.employeeId, values);
      expect(data ?? []).toEqual([]);
    }
    expect(await record(lead.employeeId)).toMatchObject({ status: "active", full_name: "Lee Lead" });

    expect((await update(mate.employeeId, { status: "archived" })).error?.code).toBe("42501");
    // Another email, or none, would unlink the account.
    for (const email of [null, uniqueEmail("moved")]) expect((await update(mate.employeeId, { email })).error?.code).toBe("42501");
    for (const { employeeId } of [lead, mate]) {
      expect((await lead.api.from("employees").delete().eq("id", employeeId).select("id")).data).toEqual([]);
      expect(await record(employeeId)).toMatchObject({ status: "active" });
    }
    expect(await roleOf(mate.id)).toBe("employee");
  });

  it("adds people, but not someone who asked to join", async () => {
    expect((await lead.api.from("employees").insert({ project_id: projectId, full_name: "New", start_date: "2026-12-01" })).error).toBeNull();
    const joiner = await createUserWithRole("pending");
    await apiClient(joiner).rpc("submit_employee_request", { p_full_name: "Joiner", p_project_id: projectId });
    const email = await emailOf(joiner);
    const add = () => lead.api.from("employees").insert({ project_id: projectId, full_name: "Joiner", email: ` ${email.toUpperCase()} `, start_date: "2026-12-01" });
    expect((await add()).error?.message).toContain("asked to join");
    const unlinked = await addEmployeeRow(projectId, "No email");
    expect((await lead.api.from("employees").update({ email }).eq("id", unlinked)).error?.code).toBe("42501");

    expect((await lead.api.from("employee_requests").select("profile_id")).data).toEqual([]);
    expect((await lead.api.rpc("approve_employee_request", { p_profile_id: joiner, p_full_name: "Joiner", p_project_id: projectId })).error?.code).toBe("42501");
    expect((await lead.api.rpc("reject_employee_request", { p_profile_id: joiner })).error?.code).toBe("42501");
    expect((await lead.api.rpc("projects_overview")).data).toMatchObject({ employee_requests: 0, admin_requests: 0 });
    expect(await roleOf(joiner)).toBe("pending");
  });

  it("cannot give access, archive the project or change anyone's role", async () => {
    expect((await lead.api.rpc("set_project_access", { p_profile_id: mate.id, p_project_id: projectId, p_level: "view" })).error?.code).toBe("42501");
    expect((await lead.api.from("projects").update({ archived: true }).eq("id", projectId)).error?.code).toBe("42501");
    expect((await lead.api.rpc("make_admin", { p_employee_id: lead.employeeId })).error?.code).toBe("42501");
  });

  it("keeps their own pages and sees only their project in every list", async () => {
    expect((await lead.api.rpc("my_account")).data).not.toBeNull();
    expect((await lead.api.rpc("my_report_weeks")).error).toBeNull();
    const overview = (await lead.api.rpc("projects_overview")).data as { projects: object[] };
    expect(overview.projects).toMatchObject([{ id: projectId, can_manage: true }]);
    const { data } = await lead.api.from("employees").select("project_id");
    expect(new Set(data!.map(({ project_id }) => project_id))).toEqual(new Set([projectId]));
  });
});

describe("a tech lead who only views the project", () => {
  it("sees it and changes nothing", async () => {
    const lead = await addPerson("view");
    const mate = await addEmployeeRow(projectId, "Mate");
    const meeting = await addMeetingRow(projectId, "2026-12-11");
    expect((await lead.api.rpc("meeting_checklist", { p_meeting_id: meeting })).data).not.toBeNull();
    expect((await lead.api.rpc("set_attended", { p_meeting_id: meeting, p_employee_id: mate, p_attended: true })).error?.code).toBe("42501");
    expect((await lead.api.from("employees").update({ full_name: "X" }).eq("id", mate).select("id")).data).toEqual([]);
    expect((await lead.api.from("meetings").delete().eq("id", meeting).select("id")).data).toEqual([]);
  });
});

describe("emails to a tech lead", () => {
  it("are the admins' weekly email, once, and never about their own report", async () => {
    const project = await addProjectRow("Emails");
    await sql("update public.projects set share_reports = true, reports_from = '2026-11-01' where id = $1", [project]);
    const [lead, mate] = [await addPerson("view", project), await addPerson(undefined, project)];
    await sql("select public.queue_report_emails('2026-12-16T06:00:00Z')");
    const queued = await sql("select recipient, profile_id, employee_id from public.email_log where project_id = $1 and kind = 'digest' and recipient = any ($2)", [
      project, [lead.email, mate.email],
    ]);
    expect(queued).toHaveLength(2);
    expect(queued).toContainEqual({ recipient: lead.email, profile_id: lead.id, employee_id: null });
    expect(queued).toContainEqual({ recipient: mate.email, profile_id: null, employee_id: mate.employeeId });

    expect((await lead.api.from("email_settings").upsert({ profile_id: lead.id, submissions: true })).error).toBeNull();
    for (const { employeeId } of [lead, mate]) await sql("select public.queue_submission_emails($1)", [await addReport(employeeId)]);
    const about = await sql("select r.employee_id from public.email_log l join public.weekly_reports r on r.id = l.report_id where l.profile_id = $1 and l.kind = 'submission'", [lead.id]);
    expect(about).toEqual([{ employee_id: mate.employeeId }]);
  });
});
