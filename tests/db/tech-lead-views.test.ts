import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addEmployeeRow, addMeetingRow, addProjectRow, createManager, giveAccess, tick } from "../helpers/project-data";
import { apiClient, createAuthUser, db, ensureSuperAdmin, sql, uniqueEmail } from "../helpers/database";

// A tech lead of one project, given View on another by the Owner.
let owner: string;
let home: string;
let other: string;
let otherMeeting: string;
let otherPerson: string;
afterAll(() => db.end());

beforeAll(async () => {
  owner = await ensureSuperAdmin();
  home = await addProjectRow("Lead's own");
  other = await addProjectRow("Viewed");
  otherPerson = await addEmployeeRow(other, "Pia Private", { email: uniqueEmail("pia"), code: `P-${Date.now()}` });
  await sql("update public.employees set phone = '555 0100', notes = 'Private note' where id = $1", [otherPerson]);
  otherMeeting = await addMeetingRow(other, "2026-12-07");
  await tick(otherMeeting, otherPerson);
  await sql(
    `insert into public.weekly_reports (employee_id, week_start, done, status, submitted_at, due_on, late)
     values ($1, '2026-11-30', 'Shipped the thing', 'submitted', now(), '2026-12-07', false)`,
    [otherPerson],
  );
  await sql(
    `insert into public.email_log (key, kind, project_id, week_start, recipient, employee_id)
     values ('tech-lead-view-' || gen_random_uuid(), (enum_range(null::public.email_kind))[1], $1, '2026-11-30', 'pia@example.com', $2)`,
    [other, otherPerson],
  );
});

const asOwner = () => apiClient(owner);
const give = (profile: string, project: string, level: "view" | "manage" | null) =>
  asOwner().rpc("set_project_access", { p_profile_id: profile, p_project_id: project, ...(level ? { p_level: level } : {}) });
const levels = async (id: string) =>
  (await sql<{ project_id: string; level: string }>("select project_id, level::text from public.project_access where profile_id = $1 order by level", [id])).map(
    ({ project_id, level }) => [project_id === home ? "home" : project_id === other ? "other" : project_id, level],
  );

/** Runs a query as this person would, for the helpers people can't call themselves. */
async function asPerson<T>(id: string, query: string, values: unknown[] = []) {
  const client = await db.connect();
  try {
    await client.query("begin");
    await client.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: id, role: "authenticated" })]);
    return (await client.query(query, values)).rows[0] as T;
  } finally {
    await client.query("rollback");
    client.release();
  }
}

/** An employee of the lead's own project who signed in, as its tech lead if there is a level. */
async function addPerson(level?: "view" | "manage") {
  const email = uniqueEmail("viewing-lead");
  const employeeId = await addEmployeeRow(home, "Vic Viewer", { email });
  const id = await createAuthUser(email);
  if (level) await giveAccess(id, home, level);
  return { id, employeeId, api: apiClient(id) };
}

describe("giving View on another project", () => {
  it("is for tech leads, only View, and only from the Owner", async () => {
    const plain = await addPerson();
    expect((await give(plain.id, other, "view")).error?.code).toBe("22023");

    const lead = await addPerson("manage");
    expect((await give(lead.id, other, "manage")).error?.code).toBe("22023");
    expect((await asOwner().rpc("manage_all_projects", { p_profile_id: lead.id })).error?.code).toBe("22023");

    const manager = await createManager();
    await giveAccess(manager, other, "manage");
    const byManager = await apiClient(manager).rpc("set_project_access", { p_profile_id: lead.id, p_project_id: other, p_level: "view" });
    expect(byManager.error?.code).toBe("42501");
    expect((await lead.api.rpc("set_project_access", { p_profile_id: lead.id, p_project_id: other, p_level: "view" })).error?.code).toBe("42501");
    expect((await lead.api.from("project_access").insert({ profile_id: lead.id, project_id: other, level: "view" } as never)).error).not.toBeNull();

    expect((await give(lead.id, other, "view")).error).toBeNull();
    expect(await levels(lead.id)).toEqual([["home", "manage"], ["other", "view"]]);
    const [entry] = await sql<{ action: string }>(
      "select action from public.audit_log where entity_id = $1 and related_id = $2 order by id desc limit 1",
      [lead.id, other],
    );
    expect(entry.action).toBe("access.granted");
  });

  it("gives nothing to someone who isn't leading, even with a row", async () => {
    const plain = await addPerson();
    await giveAccess(plain.id, other, "view");
    expect((await plain.api.from("projects").select("id")).data).toEqual([]);
  });

  it("gives nothing for a row that says Edit, which the Owner can't give", async () => {
    const lead = await addPerson("view");
    await giveAccess(lead.id, other, "manage");
    expect((await lead.api.from("meetings").insert({ project_id: other, meeting_date: "2026-12-08", start_time: "10:00" } as never)).error).not.toBeNull();
    expect(await asPerson<{ level: string }>(lead.id, "select private.project_level($1, $2)::text as level", [lead.id, other])).toEqual({ level: null });
  });
});

describe("a tech lead with View on another project", () => {
  let lead: Awaited<ReturnType<typeof addPerson>>;
  beforeAll(async () => {
    lead = await addPerson("manage");
    expect((await give(lead.id, other, "view")).error).toBeNull();
  });

  it("reads its attendance, meetings and reports", async () => {
    const projects = (await lead.api.from("projects").select("id")).data!.map(({ id }) => id);
    expect(projects.sort()).toEqual([home, other].sort());
    expect((await lead.api.from("attendance").select("employee_id").eq("project_id", other)).data).toEqual([{ employee_id: otherPerson }]);

    const report = (await lead.api.rpc("attendance_report", { p_project_id: other })).data as { employees: { id: string; full_name: string; employee_id: string | null }[] };
    expect(report.employees).toEqual([expect.objectContaining({ id: otherPerson, full_name: "Pia Private", employee_id: null })]);

    const checklist = (await lead.api.rpc("meeting_checklist", { p_meeting_id: otherMeeting })).data as { employees: object[] };
    expect(checklist.employees).toEqual([{ id: otherPerson, full_name: "Pia Private", employee_id: null, attended: true }]);
    const register = (await lead.api.rpc("project_register", { p_project_id: other })).data as { people: { employee_id: string | null }[] };
    expect(register.people.map(({ employee_id }) => employee_id)).toEqual([null]);
    expect(((await lead.api.rpc("project_meetings", { p_project_id: other })).data as object[]).length).toBeGreaterThan(0);

    expect((await lead.api.from("weekly_reports").select("done").eq("employee_id", otherPerson)).data).toEqual([{ done: "Shipped the thing" }]);
    const grid = (await lead.api.rpc("weekly_report_grid", { p_project_id: other })).data as { projects: { employees: { employee_id: string | null }[] }[] };
    expect(grid.projects[0].employees.map(({ employee_id }) => employee_id)).toEqual([null]);
    expect((await lead.api.rpc("project_people", { p_project_id: other })).data).toEqual([
      { id: otherPerson, full_name: "Pia Private", status: "active", moved_to: null, left_on: null },
    ]);
  });

  it("sees nothing personal about its people", async () => {
    expect((await lead.api.from("employees").select("id, email, phone, notes, employee_id").eq("project_id", other)).data).toEqual([]);
    expect((await lead.api.from("employees").select("id").eq("id", otherPerson)).data).toEqual([]);
    expect((await lead.api.from("email_log").select("id").eq("project_id", other)).data).toEqual([]);
    expect((await lead.api.rpc("project_conversations", { p_project_id: other })).data ?? []).toEqual([]);
    expect((await lead.api.rpc("leaver_summary", { p_employee_id: otherPerson })).data).toBeNull();
    // Their own project's people they still see in full.
    expect((await lead.api.from("employees").select("email").eq("id", lead.employeeId)).data).toHaveLength(1);
  });

  it("changes nothing there", async () => {
    const api = lead.api;
    expect((await api.rpc("set_attended", { p_meeting_id: otherMeeting, p_employee_id: otherPerson, p_attended: false })).error).not.toBeNull();
    expect((await api.rpc("mark_everyone_attended", { p_meeting_id: otherMeeting })).error).not.toBeNull();
    expect((await api.from("attendance").delete().eq("project_id", other).select("employee_id")).data ?? []).toEqual([]);
    expect((await api.from("meetings").update({ name: "Taken" } as never).eq("id", otherMeeting).select("id")).data ?? []).toEqual([]);
    expect((await api.rpc("save_meeting_notes", { p_meeting_id: otherMeeting, p_notes: "Mine", p_version: 0 })).error).not.toBeNull();
    expect((await api.from("employees").update({ full_name: "Taken" } as never).eq("id", otherPerson).select("id")).data ?? []).toEqual([]);
    expect((await api.from("projects").update({ name: "Taken" } as never).eq("id", other).select("id")).data ?? []).toEqual([]);
    const report = await sql<{ id: string }>("select id from public.weekly_reports where employee_id = $1", [otherPerson]);
    expect((await api.rpc("reopen_report", { p_report_id: report[0].id })).error).not.toBeNull();
    expect((await api.rpc("raise_blocker", { p_project_id: other, p_what: "Stuck", p_why: "Because" })).error).not.toBeNull();
    expect((await api.rpc("create_knowledge_page", { p_project_id: other, p_section_id: other, p_title: "Mine", p_body: "Text" })).error).not.toBeNull();
    expect(await sql("select 1 from public.meetings where id = $1 and name = 'Taken'", [otherMeeting])).toEqual([]);
    expect(await sql("select 1 from public.attendance where meeting_id = $1", [otherMeeting])).toHaveLength(1);
    // Work, Knowledge, time and the team stay with the project's own people.
    expect(
      await asPerson(lead.id, "select private.works_on($1) as works, private.publishes_knowledge($1) as publishes, private.reads_knowledge($1) as reads, private.can_manage_project($1) as manages, private.is_assignable($2, $1) as assignable", [other, lead.id]),
    ).toEqual({ works: false, publishes: false, reads: false, manages: false, assignable: false });
    await expect(asPerson(lead.id, "select private.check_time_target($1, null)", [other])).rejects.toThrow();
    expect(await asPerson(lead.id, "select private.is_in_team_of(p.id) as team from public.employees e join public.profiles p on p.id = e.profile_id where e.id = $1", [otherPerson]).catch(() => undefined)).not.toEqual({ team: true });
  });

  it("still leads their own project as before", async () => {
    expect(await asPerson(lead.id, "select private.can_manage_project($1) as manages, private.works_on($1) as works", [home])).toEqual({ manages: true, works: true });
  });
});

describe("the extra View ends", () => {
  const withView = async () => {
    const lead = await addPerson("view");
    expect((await give(lead.id, other, "view")).error).toBeNull();
    return lead;
  };
  const sees = async (lead: { api: ReturnType<typeof apiClient> }) => (await lead.api.from("projects").select("id").eq("id", other)).data!.length > 0;

  it("when the Owner removes their tech lead level, with an audit entry", async () => {
    const lead = await withView();
    expect(await sees(lead)).toBe(true);
    expect((await give(lead.id, home, null)).error).toBeNull();
    expect(await levels(lead.id)).toEqual([]);
    expect(await sees(lead)).toBe(false);
    const removed = await sql("select 1 from public.audit_log where action = 'access.removed' and entity_id = $1 and related_id = $2", [lead.id, other]);
    expect(removed).toHaveLength(1);
  });

  it("when they move to another project, and the Owner can give it again", async () => {
    const lead = await withView();
    await sql("update public.employees set project_id = $2 where id = $1", [lead.employeeId, other]);
    expect(await levels(lead.id)).toEqual([]);
    // Moved onto the project they could view, they don't become its tech lead.
    expect(await sees(lead)).toBe(false);
    await sql("update public.employees set project_id = $2 where id = $1", [lead.employeeId, home]);
    await giveAccess(lead.id, home, "view");
    expect((await give(lead.id, other, "view")).error).toBeNull();
    expect(await sees(lead)).toBe(true);
  });

  it("the day after their last working day, and the daily job removes the rows", async () => {
    const lead = await withView();
    await sql("update public.employees set left_on = private.project_today(project_id) - 1 where id = $1", [lead.employeeId]);
    expect(await sees(lead)).toBe(false);
    expect((await give(lead.id, other, "view")).error?.code).toBe("22023");
    await sql("select public.finish_leavers()");
    expect(await levels(lead.id)).toEqual([]);
  });

  it("when their record is archived", async () => {
    const lead = await withView();
    await sql("update public.employees set status = 'archived' where id = $1", [lead.employeeId]);
    expect(await levels(lead.id)).toEqual([]);
  });
});

describe("for everyone else", () => {
  it("managers with View still see the people's details, and the Owner sees whose project is whose", async () => {
    const manager = await createManager();
    await giveAccess(manager, other, "view");
    expect((await apiClient(manager).from("employees").select("email").eq("id", otherPerson)).data).toEqual([{ email: expect.any(String) }]);
    const checklist = (await apiClient(manager).rpc("meeting_checklist", { p_meeting_id: otherMeeting })).data as { employees: { employee_id: string | null }[] };
    expect(checklist.employees[0].employee_id).not.toBeNull();
    const lead = await addPerson("view");
    const [row] = (await asOwner().from("profiles").select("id, own_project").eq("id", lead.id)).data!;
    expect(row.own_project).toBe(home);
    expect((await apiClient(manager).from("profiles").select("own_project").eq("id", lead.id)).data).toEqual([]);
  });

  it("a plain employee sees no other project's people or reports", async () => {
    const plain = await addPerson();
    expect((await plain.api.rpc("project_people", { p_project_id: other })).data).toEqual([]);
    expect((await plain.api.rpc("meeting_checklist", { p_meeting_id: otherMeeting })).data).toBeNull();
    expect((await plain.api.rpc("project_meetings", { p_project_id: other })).data).toEqual([]);
    expect((await plain.api.rpc("attendance_report", { p_project_id: other })).data).toBeNull();
  });
});
