import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Checklist } from "@/lib/report";
import { addEmployeeRow, addMeetingRow, addProjectRow, tick } from "../helpers/project-data";
import { apiClient, createUserWithRole, db, sql } from "../helpers/supabase";

type Api = ReturnType<typeof apiClient>;
let firstId: string;
let first: Api;
let second: Api;
let projectId: string;
let meetingId: string;
let employees: string[];

beforeAll(async () => {
  firstId = await createUserWithRole("admin");
  first = apiClient(firstId);
  second = apiClient(await createUserWithRole("admin"));
});
beforeEach(async () => {
  projectId = await addProjectRow("Attendance test");
  meetingId = await addMeetingRow(projectId, "2026-11-10");
  employees = await Promise.all(["A", "B", "C", "D"].map((name) => addEmployeeRow(projectId, name)));
});
afterAll(() => db.end());

const setAttended = (api: Api, employee: string, attended: boolean) =>
  api.rpc("set_attended", { p_meeting_id: meetingId, p_employee_id: employee, p_attended: attended });

async function attended() {
  const rows = await sql<{ employee_id: string }>("select employee_id from public.attendance where meeting_id = $1", [
    meetingId,
  ]);
  return employees.map((id) => rows.some((row) => row.employee_id === id));
}

async function checklist(api: Api) {
  const { data, error } = await api.rpc("meeting_checklist", { p_meeting_id: meetingId });
  if (error) throw error;
  return data as unknown as Checklist | null;
}
const listed = async () => (await checklist(first))!.employees.map((employee) => employee.full_name).sort();

describe("set_attended", () => {
  it("ticks and unticks, and logs each real change once", async () => {
    for (const value of [true, true, false, false]) {
      expect((await setAttended(first, employees[0], value)).error).toBeNull();
      expect((await attended())[0]).toBe(value);
    }
    const log = await sql("select action from public.audit_log where related_id = $1 order by id", [meetingId]);
    expect(log.map((entry) => entry.action)).toEqual(["attendance.marked", "attendance.cleared"]);
  });

  it("keeps the first admin as the one who marked someone", async () => {
    await setAttended(first, employees[0], true);
    await setAttended(second, employees[0], true);
    const [row] = await sql("select marked_by from public.attendance where meeting_id = $1", [meetingId]);
    expect(row.marked_by).toBe(firstId);
  });

  it("lets two admins tick different employees at the same moment", async () => {
    await setAttended(first, employees[3], true);
    const results = await Promise.all([
      setAttended(first, employees[0], true),
      setAttended(second, employees[1], true),
      setAttended(second, employees[3], false),
    ]);
    expect(results.every(({ error }) => error === null)).toBe(true);
    expect(await attended()).toEqual([true, true, false, false]);
  });

  it("refuses employees who were not expected, and cancelled meetings", async () => {
    const outsider = await addEmployeeRow(await addProjectRow("Other"), "Outsider");
    const late = await addEmployeeRow(projectId, "Late", { added: "2026-11-11T00:00:00+05:30" });
    for (const id of [outsider, late]) expect((await setAttended(first, id, true)).error?.code).toBe("22023");
  });
});

describe("mark_everyone_attended", () => {
  it("ticks everyone expected, and nobody else", async () => {
    await setAttended(second, employees[1], true);
    employees.push(
      await addEmployeeRow(projectId, "Late", { added: "2026-11-11T00:00:00+05:30" }),
      await addEmployeeRow(projectId, "Left", { archived: "2026-11-09T12:00:00+05:30" }),
      await addEmployeeRow(projectId, "Last day", { archived: "2026-11-10T12:00:00+05:30" }),
    );
    expect((await first.rpc("mark_everyone_attended", { p_meeting_id: meetingId })).data).toBe(4);
    expect(await attended()).toEqual([true, true, true, true, false, false, true]);
  });
});

describe("the attendance list", () => {
  it("has every active employee as soon as a meeting is created", async () => {
    const { data, error } = await first
      .from("meetings")
      .insert({ project_id: projectId, meeting_date: "2026-11-12", start_time: "10:00", name: "New" })
      .select("id")
      .single();
    expect(error).toBeNull();
    meetingId = data!.id;
    expect(await listed()).toEqual(["A", "B", "C", "D"]);
    expect((await checklist(first))!.employees.every((employee) => !employee.attended)).toBe(true);
  });

  it("leaves out people added later or archived earlier, by the project's own dates", async () => {
    // 19:00 UTC on the 10th is already the 11th in India.
    await addEmployeeRow(projectId, "Next day", { added: "2026-11-10T19:00:00Z" });
    await addEmployeeRow(projectId, "Same day", { added: "2026-11-10T18:00:00Z" });
    await addEmployeeRow(projectId, "Archived before", { archived: "2026-11-09T18:00:00Z" });
    await addEmployeeRow(projectId, "Archived that day", { archived: "2026-11-09T19:00:00Z" });
    expect(await listed()).toEqual(["A", "Archived that day", "B", "C", "D", "Same day"]);
  });

  it("keeps someone already ticked when the meeting moves to an earlier date", async () => {
    const late = await addEmployeeRow(projectId, "Late", { added: "2026-11-10T06:00:00Z" });
    await setAttended(first, late, true);
    await first.from("meetings").update({ meeting_date: "2026-11-02" }).eq("id", meetingId);
    expect(await listed()).toContain("Late");
  });
});

describe("notes", () => {
  const save = (api: Api, notes: string, version: number) =>
    api.rpc("save_meeting_notes", { p_meeting_id: meetingId, p_notes: notes, p_version: version });

  it("saves text as typed and refuses to overwrite newer notes", async () => {
    const text = "Line one\n  <b>not bold</b>\n\n=1+1";
    expect((await save(first, text, 0)).data).toBe(1);
    const late = await save(second, "Mine", 0);
    expect(late.status).toBe(409);
    expect(await checklist(first)).toMatchObject({ notes: text, notes_version: 1 });
    expect((await save(second, "Mine", 1)).data).toBe(2);
  });

  it("limits the length in the database too", async () => {
    expect((await save(first, "x".repeat(10_000), 0)).error).toBeNull();
    expect((await save(first, "x".repeat(10_001), 1)).error?.code).toBe("23514");
  });

  it("logs who edited and when, without the text or an entry for every pause", async () => {
    await save(first, "Asha is leaving", 0);
    await save(first, "Asha is leaving soon", 1);
    await save(second, "Nobody is leaving", 2);
    const log = await sql("select action, actor_id, before, after from public.audit_log where entity_id = $1 order by id", [meetingId]);
    expect(log).toHaveLength(2);
    expect(log[0]).toEqual({ action: "meeting.notes_edited", actor_id: firstId, before: null, after: null });
    await first.from("meetings").delete().eq("id", meetingId);
    expect(await sql("select 1 from public.audit_log where (before::text || after::text) like '%leaving%'")).toEqual([]);
  });
});

describe.each(["pending", "rejected", "revoked", "signed out"] as const)("a user who is %s", (who) => {
  it("cannot read a meeting or its notes, tick anyone or write notes", async () => {
    const api = apiClient(who === "signed out" ? undefined : await createUserWithRole(who));
    await tick(meetingId, employees[0]);
    await sql("update public.meetings set notes = 'Private' where id = $1", [meetingId]);
    for (const { data } of [
      await api.rpc("meeting_checklist", { p_meeting_id: meetingId }),
      await api.rpc("project_meetings", { p_project_id: projectId }),
      await api.from("meetings").select("notes").eq("id", meetingId),
    ]) {
      expect(data ?? []).toEqual([]);
    }
    const results = await Promise.all([
      setAttended(api, employees[0], false),
      setAttended(api, employees[1], true),
      api.rpc("mark_everyone_attended", { p_meeting_id: meetingId }),
      api.rpc("save_meeting_notes", { p_meeting_id: meetingId, p_notes: "Changed", p_version: 1 }),
    ]);
    for (const { error } of results) expect(error?.code).toBe("42501");
    await api.from("meetings").update({ notes: "Changed" }).eq("id", meetingId);
    expect(await attended()).toEqual([true, false, false, false]);
    expect((await checklist(first))!.notes).toBe("Private");
  });
});
