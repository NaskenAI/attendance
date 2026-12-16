import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Database } from "@/lib/database.types";
import {
  apiClient,
  createUserWithRole,
  db,
  ensureSuperAdmin,
  sql,
} from "../helpers/supabase";

const tables = ["classes", "students", "sessions", "attendance"] as const;

let superAdminId: string;
let adminId: string;
let classId: string;
let studentId: string;
let sessionId: string;

type Mark = Database["public"]["Tables"]["attendance"]["Insert"];

/** A trigger fills class_id, which the generated types cannot know. */
function mark(session_id: string, student_id: string, status: Mark["status"]) {
  return { session_id, student_id, status } as Mark;
}

async function addClass(name: string) {
  const { data, error } = await apiClient(adminId)
    .from("classes")
    .insert({ name, timezone: "Asia/Kolkata" })
    .select("id, created_by, low_attendance_threshold")
    .single();
  if (error) throw error;
  return data;
}

async function addStudent(class_id: string, full_name: string, roll_number?: string) {
  const { data, error } = await apiClient(adminId)
    .from("students")
    .insert({ class_id, full_name, roll_number })
    .select("id")
    .single();
  if (error) throw error;
  return data.id;
}

async function addSession(class_id: string, session_date: string, label?: string) {
  const { data, error } = await apiClient(adminId)
    .from("sessions")
    .insert({ class_id, session_date, label })
    .select("id")
    .single();
  if (error) throw error;
  return data.id;
}

beforeAll(async () => {
  superAdminId = await ensureSuperAdmin();
  adminId = await createUserWithRole("admin");
  classId = (await addClass("Access test class")).id;
  studentId = await addStudent(classId, "Access Test Student", "A1");
  sessionId = await addSession(classId, "2026-12-01");
  const { error } = await apiClient(adminId)
    .from("attendance")
    .insert(mark(sessionId, studentId, "present"));
  if (error) throw error;
});
afterAll(() => db.end());

describe.each(["pending", "rejected", "revoked", "signed out"] as const)("a user who is %s", (who) => {
  let api: ReturnType<typeof apiClient>;
  beforeAll(async () => {
    api = apiClient(who === "signed out" ? undefined : await createUserWithRole(who));
  });

  it("reads no rows from any class table or the audit log", async () => {
    for (const table of [...tables, "audit_log"] as const) {
      const { data } = await api.from(table).select("*");
      expect(data ?? [], table).toEqual([]);
    }
  });

  it("cannot add anything", async () => {
    const results = await Promise.all([
      api.from("classes").insert({ name: "x", timezone: "Asia/Kolkata" }),
      api.from("students").insert({ class_id: classId, full_name: "x" }),
      api.from("sessions").insert({ class_id: classId, session_date: "2026-12-02" }),
      api.from("attendance").insert(mark(sessionId, studentId, "absent")),
    ]);
    for (const { error } of results) expect(error).not.toBeNull();
  });

  it("cannot change or delete anything", async () => {
    await api.from("classes").update({ name: "changed" }).eq("id", classId);
    await api.from("students").update({ full_name: "changed" }).eq("id", studentId);
    await api.from("sessions").update({ label: "changed" }).eq("id", sessionId);
    await api.from("attendance").update({ status: "absent" }).eq("session_id", sessionId);
    await api.from("attendance").delete().eq("session_id", sessionId);
    await api.from("sessions").delete().eq("id", sessionId);
    await api.from("students").delete().eq("id", studentId);

    const [row] = await sql(
      `select c.name, s.full_name, se.label, a.status
       from public.classes c
       join public.students s on s.class_id = c.id
       join public.sessions se on se.class_id = c.id
       join public.attendance a on a.session_id = se.id and a.student_id = s.id
       where c.id = $1`,
      [classId],
    );
    expect(row).toEqual({
      name: "Access test class",
      full_name: "Access Test Student",
      label: null,
      status: "present",
    });
  });
});

describe("an approved admin", () => {
  it("loses access on the next request after being revoked", async () => {
    const id = await createUserWithRole("admin");
    const api = apiClient(id);
    expect((await api.from("classes").select("id").eq("id", classId)).data).toHaveLength(1);
    await apiClient(superAdminId).rpc("decide_access", { p_profile_id: id, p_decision: "revoke" });
    expect((await api.from("classes").select("id").eq("id", classId)).data).toEqual([]);
  });

  it("cannot forge who created or marked something", async () => {
    const created = await addClass("Forgery test");
    expect(created).toMatchObject({ created_by: adminId, low_attendance_threshold: 75 });
    const { error } = await apiClient(adminId)
      .from("classes")
      .insert({ name: "x", timezone: "Asia/Kolkata", created_by: superAdminId });
    expect(error?.code).toBe("42501");
    const [mark] = await sql("select marked_by from public.attendance where session_id = $1", [sessionId]);
    expect(mark).toEqual({ marked_by: adminId });
  });

  it("cannot permanently delete a student or read the audit log", async () => {
    const api = apiClient(adminId);
    expect((await api.from("students").delete().eq("id", studentId).select("id")).data).toEqual([]);
    expect((await api.from("audit_log").select("id")).data).toEqual([]);
    expect((await api.from("students").select("id").eq("id", studentId)).data).toHaveLength(1);
  });
});

describe("data rules", () => {
  it("rejects a mark for a student from another class", async () => {
    const other = await addClass("Other class");
    const outsider = await addStudent(other.id, "Outsider");
    const { error } = await apiClient(adminId)
      .from("attendance")
      .insert(mark(sessionId, outsider, "present"));
    expect(error?.code).toBe("23503");
  });

  it("rejects a second session that differs only by blanks, and allows a label", async () => {
    await expect(addSession(classId, "2026-12-01")).rejects.toMatchObject({ code: "23505" });
    await expect(addSession(classId, "2026-12-01", "Lab")).resolves.toBeTruthy();
  });

  it("keeps roll numbers unique within a class but not across classes", async () => {
    await expect(addStudent(classId, "Duplicate", " a1 ")).rejects.toMatchObject({ code: "23505" });
    const other = await addClass("Roll number class");
    await expect(addStudent(other.id, "Same roll", "A1")).resolves.toBeTruthy();
  });

  it("rejects an unknown timezone", async () => {
    await expect(sql("update public.classes set timezone = 'Mars/Base' where id = $1", [classId])).rejects.toThrow(
      "unknown timezone",
    );
  });

  it("sets and clears archived_at with the status", async () => {
    const id = await addStudent(classId, "Archive Me");
    const api = apiClient(adminId);
    const archived = await api.from("students").update({ status: "archived" }).eq("id", id).select("archived_at").single();
    expect(archived.data?.archived_at).not.toBeNull();
    const restored = await api.from("students").update({ status: "active" }).eq("id", id).select("archived_at").single();
    expect(restored.data?.archived_at).toBeNull();
  });
});

describe("audit log", () => {
  it("permanent deletion removes the student's marks and scrubs their details", async () => {
    const id = await addStudent(classId, "Scrub Me", "S-9");
    await apiClient(adminId)
      .from("attendance")
      .insert(mark(sessionId, id, "absent"));
    const { error } = await apiClient(superAdminId).from("students").delete().eq("id", id);
    expect(error).toBeNull();

    expect(await sql("select 1 from public.attendance where student_id = $1", [id])).toEqual([]);
    const log = await sql(
      "select action, actor_id, before, after from public.audit_log where entity_id = $1 order by id",
      [id],
    );
    const scrubbed = { before: null, after: null };
    expect(log).toEqual([
      { action: "student.created", actor_id: adminId, ...scrubbed },
      { action: "attendance.marked", actor_id: adminId, ...scrubbed },
      { action: "student.deleted", actor_id: superAdminId, ...scrubbed },
    ]);
    expect(await sql("select 1 from public.audit_log where (before::text || after::text) like '%Scrub Me%'")).toEqual([]);
  });

  it("records a deleted session with its counts", async () => {
    const id = await addSession(classId, "2026-12-03");
    await apiClient(adminId).from("attendance").insert(mark(id, studentId, "present"));
    await apiClient(adminId).from("sessions").delete().eq("id", id);
    const log = await sql<{ action: string; before: object }>(
      "select action, before from public.audit_log where entity_id = $1 or related_id = $1 order by id",
      [id],
    );
    expect(log.map((entry) => entry.action)).toEqual(["attendance.marked", "session.deleted"]);
    expect(log[1].before).toMatchObject({ present: 1, absent: 0, session_date: "2026-12-03" });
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
