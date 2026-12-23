import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Database } from "@/lib/database.types";
import { addScheduleRow, createManager, giveAccess, uniqueCode } from "../helpers/project-data";
import {
  apiClient,
  createUserWithRole,
  db,
  ensureSuperAdmin,
  sql,
} from "../helpers/database";

const tables = ["projects", "project_access", "project_schedules", "employees", "meetings", "attendance", "employee_requests", "weekly_reports", "project_repositories", "github_accounts", "report_activity", "project_files", "email_settings", "email_log"] as const;
const code = uniqueCode();

let superAdminId: string;
let adminId: string;
let projectId: string;
let employeeId: string;
let meetingId: string;

type NewEmployee = Database["public"]["Tables"]["employees"]["Insert"];
type Mark = Database["public"]["Tables"]["attendance"]["Insert"];

/** A trigger fills project_id, which the generated types cannot know. */
function mark(meeting_id: string, employee_id: string) {
  return { meeting_id, employee_id } as Mark;
}

async function addProject(name: string) {
  const { data, error } = await apiClient(superAdminId)
    .from("projects")
    .insert({ name, timezone: "Asia/Kolkata" })
    .select("id, created_by, low_attendance_threshold")
    .single();
  if (error) throw error;
  await giveAccess(adminId, data.id);
  return data;
}

async function addEmployee(project_id: string, full_name: string, employee_id?: string) {
  const { data, error } = await apiClient(adminId)
    .from("employees")
    .insert({ project_id, full_name, employee_id } as NewEmployee)
    .select("id")
    .single();
  if (error) throw error;
  return data.id;
}

async function addMeeting(project_id: string, meeting_date: string, start_time = "09:00") {
  const { data, error } = await apiClient(adminId)
    .from("meetings")
    .insert({ project_id, meeting_date, start_time, name: "Weekly" })
    .select("id")
    .single();
  if (error) throw error;
  return data.id;
}

beforeAll(async () => {
  superAdminId = await ensureSuperAdmin();
  adminId = await createManager();
  projectId = (await addProject("Access test project")).id;
  employeeId = await addEmployee(projectId, "Access Test Employee", code);
  meetingId = await addMeeting(projectId, "2026-12-01");
  await addScheduleRow(projectId, "2026-12-01", [1], "09:00");
  const { error } = await apiClient(adminId)
    .from("attendance")
    .insert(mark(meetingId, employeeId));
  if (error) throw error;
});
afterAll(() => db.end());

describe.each(["pending", "rejected", "revoked", "employee", "signed out"] as const)("a user who is %s", (who) => {
  let api: ReturnType<typeof apiClient>;
  beforeAll(async () => {
    api = apiClient(who === "signed out" ? undefined : await createUserWithRole(who));
  });

  it("reads no rows from any project table or the audit log", async () => {
    for (const table of [...tables, "audit_log"] as const) {
      const { data } = await api.from(table).select("*");
      expect(data ?? [], table).toEqual([]);
    }
  });

  it("cannot add anything", async () => {
    const results = await Promise.all([
      api.from("projects").insert({ name: "x", timezone: "Asia/Kolkata" }),
      api.from("employees").insert({ project_id: projectId, full_name: "x" } as NewEmployee),
      api.from("meetings").insert({ project_id: projectId, meeting_date: "2026-12-02", start_time: "09:00", name: "x" }),
      api.from("attendance").insert(mark(meetingId, employeeId)),
    ]);
    for (const { error } of results) expect(error).not.toBeNull();
  });

  it("cannot change or delete anything", async () => {
    await api.from("projects").update({ name: "changed" }).eq("id", projectId);
    await api.from("employees").update({ full_name: "changed" }).eq("id", employeeId);
    await api.from("meetings").update({ name: "changed" }).eq("id", meetingId);
    await api.from("project_schedules").delete().eq("project_id", projectId);
    await api.from("attendance").delete().eq("meeting_id", meetingId);
    await api.from("meetings").delete().eq("id", meetingId);
    await api.from("employees").delete().eq("id", employeeId);

    const [row] = await sql(
      `select p.name as project, e.full_name, m.name as meeting, s.weekdays
       from public.projects p
       join public.employees e on e.project_id = p.id
       join public.meetings m on m.project_id = p.id
       join public.attendance a on a.meeting_id = m.id and a.employee_id = e.id
       join public.project_schedules s on s.project_id = p.id
       where p.id = $1`,
      [projectId],
    );
    expect(row).toEqual({
      project: "Access test project",
      full_name: "Access Test Employee",
      meeting: "Weekly",
      weekdays: [1],
    });
  });
});

describe("an approved admin", () => {
  it("loses access on the next request after being revoked", async () => {
    const id = await createManager();
    await giveAccess(id, projectId);
    const api = apiClient(id);
    expect((await api.from("projects").select("id").eq("id", projectId)).data).toHaveLength(1);
    await apiClient(superAdminId).rpc("decide_access", { p_profile_id: id, p_decision: "revoke" });
    expect((await api.from("projects").select("id").eq("id", projectId)).data).toEqual([]);
  });

  it("cannot forge who created or marked something", async () => {
    const created = await addProject("Forgery test");
    expect(created).toMatchObject({ created_by: superAdminId, low_attendance_threshold: 75 });
    const { error } = await apiClient(superAdminId)
      .from("projects")
      .insert({ name: "x", timezone: "Asia/Kolkata", created_by: adminId });
    expect(error?.code).toBe("42501");
    const [mark] = await sql("select marked_by from public.attendance where meeting_id = $1", [meetingId]);
    expect(mark).toEqual({ marked_by: adminId });
  });

  it("cannot permanently delete an employee or read the audit log", async () => {
    const api = apiClient(adminId);
    expect((await api.from("employees").delete().eq("id", employeeId).select("id")).data).toEqual([]);
    expect((await api.from("audit_log").select("id")).data).toEqual([]);
    expect((await api.from("employees").select("id").eq("id", employeeId)).data).toHaveLength(1);
  });
});

describe("data rules", () => {
  it("rejects a mark for an employee from another project", async () => {
    const other = await addProject("Other project");
    const outsider = await addEmployee(other.id, "Outsider");
    const { error } = await apiClient(adminId)
      .from("attendance")
      .insert(mark(meetingId, outsider));
    expect(error?.code).toBe("23503");
  });

  it("allows one meeting at each date and time in a project", async () => {
    await expect(addMeeting(projectId, "2026-12-01")).rejects.toMatchObject({ code: "23505" });
    await expect(addMeeting(projectId, "2026-12-01", "14:00")).resolves.toBeTruthy();
    const other = await addProject("Meeting project");
    await expect(addMeeting(other.id, "2026-12-01")).resolves.toBeTruthy();
  });

  it("keeps employee IDs unique across all projects, ignoring case, even when archived", async () => {
    const other = await addProject("Employee ID project");
    await apiClient(adminId).from("employees").update({ status: "archived" }).eq("id", employeeId);
    await expect(addEmployee(other.id, "Duplicate", ` ${code.toLowerCase()} `)).rejects.toMatchObject({ code: "23505" });
    await apiClient(adminId).from("employees").update({ status: "active" }).eq("id", employeeId);
    await addEmployee(other.id, "No ID");
    await expect(addEmployee(other.id, "No ID either")).resolves.toBeTruthy();
  });

  it("cannot link a meeting to a schedule by hand", async () => {
    const api = apiClient(adminId);
    const row = { project_id: projectId, meeting_date: "2026-12-04", start_time: "09:00", name: "x" };
    expect((await api.from("meetings").insert({ ...row, scheduled_for: "2026-12-07" })).error?.code).toBe("42501");
  });

  it("rejects an unknown timezone", async () => {
    await expect(sql("update public.projects set timezone = 'Mars/Base' where id = $1", [projectId])).rejects.toThrow(
      "unknown timezone",
    );
  });

  it("sets and clears archived_at with the status", async () => {
    const id = await addEmployee(projectId, "Archive Me");
    const api = apiClient(adminId);
    const archived = await api.from("employees").update({ status: "archived" }).eq("id", id).select("archived_at").single();
    expect(archived.data?.archived_at).not.toBeNull();
    const restored = await api.from("employees").update({ status: "active" }).eq("id", id).select("archived_at").single();
    expect(restored.data?.archived_at).toBeNull();
  });
});

describe("audit log", () => {
  it("permanent deletion is refused once someone has marks, and keeps them", async () => {
    const id = await addEmployee(projectId, "Keep Me", uniqueCode());
    await apiClient(adminId).from("attendance").insert(mark(meetingId, id));
    await apiClient(superAdminId).from("employees").delete().eq("id", id);
    expect(await sql("select 1 from public.employees where id = $1", [id])).toHaveLength(1);
    expect(await sql("select 1 from public.attendance where employee_id = $1", [id])).toHaveLength(1);
  });

  it("permanent deletion of a mistake scrubs their details from the log", async () => {
    const id = await addEmployee(projectId, "Scrub Me", uniqueCode());
    await apiClient(adminId).from("employees").update({ phone: "+91 90000 00001" }).eq("id", id);
    const { error } = await apiClient(superAdminId).from("employees").delete().eq("id", id);
    expect(error).toBeNull();
    expect(await sql("select 1 from public.employees where id = $1", [id])).toEqual([]);
    const log = await sql(
      "select action, actor_id, before, after from public.audit_log where entity_id = $1 order by id",
      [id],
    );
    const scrubbed = { before: null, after: null };
    expect(log).toEqual([
      { action: "employee.created", actor_id: adminId, ...scrubbed },
      { action: "employee.edited", actor_id: adminId, ...scrubbed },
      { action: "employee.deleted", actor_id: superAdminId, ...scrubbed },
    ]);
    expect(await sql("select 1 from public.audit_log where (before::text || after::text) like '%Scrub Me%'")).toEqual([]);
  });

  it("records a deleted meeting with its attendance", async () => {
    const id = await addMeeting(projectId, "2026-12-03");
    await apiClient(adminId).from("attendance").insert(mark(id, employeeId));
    await apiClient(adminId).from("meetings").delete().eq("id", id);
    const log = await sql<{ action: string; before: object }>(
      "select action, before from public.audit_log where entity_id = $1 or related_id = $1 order by id",
      [id],
    );
    expect(log.map((entry) => entry.action)).toEqual(["attendance.marked", "meeting.deleted"]);
    expect(log[1].before).toMatchObject({ attended: 1, name: "Weekly", meeting_date: "2026-12-03" });
  });
});

describe("schema safety net", () => {
  it("every public table has Row Level Security on", async () => {
    expect(
      await sql(
        `select relname from pg_class where relnamespace = 'public'::regnamespace
         and relkind in ('r', 'p') and not relrowsecurity`,
      ),
    ).toEqual([]);
  });

  it("signed-out users have no table or function access", async () => {
    expect(
      await sql(
        `select relname as name from pg_class where relnamespace = 'public'::regnamespace
           and relkind in ('r', 'p', 'v', 'm')
           and has_any_column_privilege('anon', oid, 'select, insert, update')
         union all
         select proname from pg_proc where pronamespace in ('public'::regnamespace, 'private'::regnamespace)
           and has_function_privilege('anon', oid, 'execute')`,
      ),
    ).toEqual([]);
  });
});
