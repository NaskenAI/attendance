import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, todayIn } from "@/lib/dates";
import type { AttendanceReport, ListedMeeting } from "@/lib/report";
import type { ProjectOverview } from "@/lib/project-home";
import { addEmployeeRow, addMeetingRow, addProjectRow, addScheduleRow, createManager, tick } from "../helpers/project-data";
import { apiClient, createUserWithRole, db, ensureSuperAdmin, sql } from "../helpers/supabase";

type Api = ReturnType<typeof apiClient>;
let api: Api;
let other: Api;
let superAdmin: Api;
const everyDay = [1, 2, 3, 4, 5, 6, 7];
const zone = "Asia/Kolkata";

beforeAll(async () => {
  api = apiClient(await createManager());
  other = apiClient(await createManager());
  superAdmin = apiClient(await ensureSuperAdmin());
});
afterAll(() => db.end());

async function report(projectId: string, from?: string, to?: string) {
  const { data, error } = await api.rpc("attendance_report", {
    p_project_id: projectId, p_period: from || to ? "custom" : "all", p_from: from, p_to: to,
  });
  if (error) throw error;
  return data as unknown as AttendanceReport;
}
async function todayFor(projectId: string) {
  const { data, error } = await api.rpc("projects_overview");
  if (error) throw error;
  const project = (data as unknown as { projects: ProjectOverview[] }).projects.find(({ id }) => id === projectId);
  return project?.today ? { day: project.day, ...project.today } : undefined;
}
async function meetingsOf(projectId: string) {
  const { data, error } = await api.rpc("project_meetings", { p_project_id: projectId });
  if (error) throw error;
  return data as unknown as ListedMeeting[];
}
const scheduled = async (projectId: string, from: string | null, to: string) =>
  (
    await sql<{ day: string; start_time: string }>(
      "select day::text, start_time::text from private.scheduled_dates($1, $2, $3) order by day",
      [projectId, from, to],
    )
  ).map(({ day, start_time }) => `${day} ${start_time.slice(0, 5)}`);
const save = (client: Api, projectId: string, weekdays: number[], time?: string, startDate?: string) =>
  client.rpc("save_project", {
    p_id: projectId, p_name: "Saved", p_timezone: zone, p_threshold: 75, p_weekdays: weekdays,
    p_start_time: time, p_start_date: startDate,
  });
const start = (client: Api, projectId: string, date: string, reason?: string) =>
  client.rpc("save_scheduled_meeting", { p_project_id: projectId, p_date: date, p_cancel_reason: reason });

/*
 * Mon/Wed/Fri 09:00 from Mon 22 June, Tue 16:00 from Mon 6 July, nothing from
 * Mon 27 July. The week of 29 June spans two months.
 */
async function addPastSchedule(name: string) {
  const projectId = await addProjectRow(name);
  await addScheduleRow(projectId, "2026-06-22", [1, 3, 5], "09:00");
  await addScheduleRow(projectId, "2026-07-06", [2], "16:00");
  await addScheduleRow(projectId, "2026-07-27", [], "16:00");
  return projectId;
}

describe("scheduled dates", () => {
  it("follow the version in force on each date, across weeks and months", async () => {
    const projectId = await addPastSchedule("Dates");
    expect(await scheduled(projectId, null, "2026-12-31")).toEqual([
      "2026-06-22 09:00", "2026-06-24 09:00", "2026-06-26 09:00",
      "2026-06-29 09:00", "2026-07-01 09:00", "2026-07-03 09:00",
      "2026-07-07 16:00", "2026-07-14 16:00", "2026-07-21 16:00",
    ]);
    expect(await scheduled(projectId, "2026-06-30", "2026-07-07")).toEqual([
      "2026-07-01 09:00", "2026-07-03 09:00", "2026-07-07 16:00",
    ]);
  });

  it("use each project's own date for today", async () => {
    // These two places are always on different dates.
    for (const timezone of ["Pacific/Kiritimati", "Pacific/Pago_Pago"]) {
      const projectId = await addProjectRow(timezone, { timezone });
      await addScheduleRow(projectId, "2026-01-01", everyDay, "00:15");
      expect(await todayFor(projectId)).toMatchObject({ day: todayIn(timezone), status: "not_started" });
      const rows = await meetingsOf(projectId);
      expect(rows[0]).toMatchObject({ meeting_date: addDays(todayIn(timezone), -1), status: "not_recorded" });
      const tomorrow = await start(api, projectId, addDays(todayIn(timezone), 1));
      expect(tomorrow.error?.code).toBe("22023");
    }
  });
});

describe("reports with a schedule", () => {
  it("count cancelled and unrecorded dates apart, and never as missed", async () => {
    const projectId = await addPastSchedule("Counts");
    const asha = await addEmployeeRow(projectId, "Asha");
    await tick(await addMeetingRow(projectId, "2026-06-22"), asha);
    await addMeetingRow(projectId, "2026-06-24", { cancelled: "Holiday" });
    // Held at another time that day, and nobody came.
    await addMeetingRow(projectId, "2026-06-26", { time: "11:00" });
    const moved = await addMeetingRow(projectId, "2026-07-01");
    await sql("update public.meetings set meeting_date = '2026-07-02', start_time = '10:00' where id = $1", [moved]);
    await tick(moved, asha);
    await tick(await addMeetingRow(projectId, "2026-07-07", { time: "16:00" }), asha);
    // On a day with nothing scheduled.
    await tick(await addMeetingRow(projectId, "2026-07-10"), asha);

    const data = await report(projectId);
    expect(data.figures).toMatchObject({ scheduled: 9, held: 5, cancelled: 1, not_recorded: 4, expected: 5, attended: 4 });
    expect(data.employees[0]).toMatchObject({ expected: 5, attended: 4, missed: 1, percent: 80 });
    expect(data.gaps.map((gap) => [gap.meeting_date, gap.status, gap.cancel_reason])).toEqual([
      ["2026-06-24", "cancelled", "Holiday"],
      ["2026-06-29", "not_recorded", null],
      ["2026-07-03", "not_recorded", null],
      ["2026-07-14", "not_recorded", null],
      ["2026-07-21", "not_recorded", null],
    ]);
    const counts = (groups: AttendanceReport["weeks"]) =>
      groups.map((group) => [group.key, group.scheduled, group.held, group.cancelled, group.not_recorded]);
    expect(counts(data.weeks)).toEqual([
      ["2026-06-22", 3, 2, 1, 0],
      ["2026-06-29", 3, 1, 0, 2],
      ["2026-07-06", 1, 2, 0, 0],
      ["2026-07-13", 1, 0, 0, 1],
      ["2026-07-20", 1, 0, 0, 1],
    ]);
    expect(counts(data.months)).toEqual([["2026-06-01", 4, 2, 1, 1], ["2026-07-01", 5, 3, 0, 3]]);
    expect(data.projects).toMatchObject([{ key: projectId, project_name: "Counts", scheduled: 9, held: 5, average_attended: 0.8 }]);

    // The same dates in the project's own list.
    const rows = await meetingsOf(projectId);
    expect(rows.filter(({ status }) => status === "not_recorded")).toHaveLength(4);
    expect(rows.find(({ status }) => status === "cancelled")).toMatchObject({ meeting_date: "2026-06-24", cancel_reason: "Holiday" });
  });

  it("do not count today until its meeting is started", async () => {
    const projectId = await addProjectRow("Today");
    await addScheduleRow(projectId, todayIn(zone), everyDay, "00:00");
    expect((await report(projectId)).figures).toMatchObject({ scheduled: 0, not_recorded: 0 });
    await start(api, projectId, todayIn(zone));
    expect((await report(projectId)).figures).toMatchObject({ scheduled: 1, held: 1 });
  });
});

describe("editing a schedule", () => {
  it("changes nothing in the past", async () => {
    const projectId = await addPastSchedule("Edited");
    await tick(await addMeetingRow(projectId, "2026-06-22"), await addEmployeeRow(projectId, "Asha"));
    const before = await report(projectId);
    const datesBefore = await scheduled(projectId, null, addDays(todayIn(zone), -1));
    expect((await save(api, projectId, everyDay, "07:30")).error).toBeNull();
    expect((await save(api, projectId, [6, 1, 1], "08:30")).error).toBeNull();
    expect({ ...(await report(projectId)), project: null }).toEqual({
      ...before, project: null,
      // Only the project's name was changed by these saves.
      projects: before.projects.map((group) => ({ ...group, project_name: "Saved" })),
      meetings: before.meetings.map((meeting) => ({ ...meeting, project_name: "Saved" })),
      gaps: before.gaps.map((gap) => ({ ...gap, project_name: "Saved" })),
      employees: before.employees.map((employee) => ({ ...employee, project_name: "Saved" })),
    });
    expect(await scheduled(projectId, null, addDays(todayIn(zone), -1))).toEqual(datesBefore);
    const versions = await sql("select effective_from::text, weekdays from public.project_schedules where project_id = $1 order by 1", [projectId]);
    expect(versions).toHaveLength(4);
    expect(versions[3]).toEqual({ effective_from: todayIn(zone), weekdays: [1, 6] });
  });

  it("cannot be backdated or removed through the API", async () => {
    const projectId = await addPastSchedule("Backdated");
    const forged = await api
      .from("project_schedules")
      .insert({ project_id: projectId, effective_from: "2026-06-01", weekdays: everyDay, start_time: "09:00" });
    expect(forged.error?.code).toBe("42501");
    await api.from("project_schedules").delete().eq("project_id", projectId);
    expect(await scheduled(projectId, null, "2026-12-31")).toHaveLength(9);
  });

  it("starts with the project, saves nothing when unchanged, and rejects days without a time", async () => {
    const projectId = await addProjectRow("Future");
    const startDate = addDays(todayIn(zone), 40);
    await save(api, projectId, everyDay, "09:00", startDate);
    await save(api, projectId, everyDay, "09:00", startDate);
    expect((await scheduled(projectId, null, addDays(startDate, 2)))[0]).toBe(`${startDate} 09:00`);
    expect(await sql("select 1 from public.project_schedules where project_id = $1", [projectId])).toHaveLength(1);
    expect((await save(api, projectId, [1])).error?.code).toBe("23514");
    expect((await save(api, projectId, [8], "09:00")).error?.code).toBe("23514");
  });

  it("stops while the project is archived and comes back when it is restored", async () => {
    const projectId = await addProjectRow("Paused");
    await addScheduleRow(projectId, "2026-12-01", everyDay, "09:00");
    const pastDates = (await scheduled(projectId, null, addDays(todayIn(zone), -1))).length;
    await superAdmin.from("projects").update({ archived: true }).eq("id", projectId);
    expect(await todayFor(projectId)).toBeUndefined();
    expect(await scheduled(projectId, null, addDays(todayIn(zone), 30))).toHaveLength(pastDates);
    await superAdmin.from("projects").update({ archived: false }).eq("id", projectId);
    expect(await todayFor(projectId)).toMatchObject({ status: "not_started", start_time: "09:00" });
  });
});

describe("starting and cancelling", () => {
  async function dueToday() {
    const projectId = await addProjectRow("Due");
    await addScheduleRow(projectId, "2026-12-01", everyDay, "09:30");
    return { projectId, today: todayIn(zone) };
  }

  it("opens the same meeting however many times it is started", async () => {
    const { projectId, today } = await dueToday();
    const together = await Promise.all([start(api, projectId, today), start(other, projectId, today)]);
    const again = await start(other, projectId, today);
    expect(new Set([...together, again].map(({ data }) => data)).size).toBe(1);
    const rows = await sql("select start_time, scheduled_for::text from public.meetings where project_id = $1", [projectId]);
    expect(rows).toEqual([{ start_time: "09:30:00", scheduled_for: today }]);

    // Still the same one after its time is changed, or the schedule is.
    await api.from("meetings").update({ start_time: "10:15", name: "Moved" }).eq("project_id", projectId);
    await save(api, projectId, everyDay, "18:00");
    expect((await start(api, projectId, today)).data).toBe(again.data);
    expect(await todayFor(projectId)).toMatchObject({ meeting_id: again.data, status: "in_progress" });
    await api.from("meetings").update({ finished_at: new Date().toISOString() }).eq("project_id", projectId);
    expect(await todayFor(projectId)).toMatchObject({ status: "done" });

    // Archiving the project takes the meeting off today's list, even though it was started.
    await superAdmin.from("projects").update({ archived: true }).eq("id", projectId);
    expect(await todayFor(projectId)).toBeUndefined();
    expect((await meetingsOf(projectId)).map((meeting) => meeting.id)).toContain(again.data);
  });

  it("an unscheduled meeting earlier today does not replace the scheduled one", async () => {
    const { projectId, today } = await dueToday();
    await addMeetingRow(projectId, today, { time: "08:00" });
    expect(await todayFor(projectId)).toMatchObject({ status: "not_started" });
  });

  it("cancels with a reason, refuses ticks, and can be recorded as held after all", async () => {
    const { projectId, today } = await dueToday();
    const employeeId = await addEmployeeRow(projectId, "Asha");
    const { data: id } = await start(api, projectId, today, "Holiday");
    expect(await todayFor(projectId)).toMatchObject({ status: "cancelled" });
    expect((await api.rpc("set_attended", { p_meeting_id: id!, p_employee_id: employeeId, p_attended: true })).error).not.toBeNull();
    expect((await api.rpc("mark_everyone_attended", { p_meeting_id: id! })).data).toBe(0);
    expect((await report(projectId)).employees[0]).toMatchObject({ expected: 0, missed: 0 });

    expect((await api.from("meetings").update({ status: "held", cancel_reason: null }).eq("id", id!)).error).toBeNull();
    expect((await api.rpc("set_attended", { p_meeting_id: id!, p_employee_id: employeeId, p_attended: true })).error).toBeNull();
    const log = await sql("select action from public.audit_log where entity_id = $1 order by id", [id]);
    expect(log.map((entry) => entry.action)).toEqual(["meeting.cancelled", "meeting.edited"]);
  });

  it("never cancels a meeting that was started", async () => {
    const { projectId, today } = await dueToday();
    const { data: id } = await start(api, projectId, today);
    expect((await start(other, projectId, today, "Too late")).data).toBe(id);
    expect(await todayFor(projectId)).toMatchObject({ status: "in_progress" });
    const direct = await api.from("meetings").update({ status: "cancelled", cancel_reason: "x" }).eq("id", id!);
    expect(direct.error?.code).toBe("22023");
  });

  it("records a past date late, and refuses days with nothing scheduled", async () => {
    const projectId = await addPastSchedule("Late");
    const { data: id } = await start(api, projectId, "2026-06-29");
    const rows = await meetingsOf(projectId);
    expect(rows.find((row) => row.id === id)).toMatchObject({ name: "29 Jun 2026, 9:00 am", status: "held" });
    expect((await start(api, projectId, "2026-06-30")).error?.code).toBe("22023");
    // Deleting it makes the date unrecorded again.
    await api.from("meetings").delete().eq("id", id!);
    expect((await meetingsOf(projectId)).some((row) => row.meeting_date === "2026-06-29" && row.id === null)).toBe(true);
  });
});

it.each(["pending", "rejected", "revoked", "signed out"] as const)("gives nothing to a user who is %s", async (who) => {
  const outsider = apiClient(who === "signed out" ? undefined : await createUserWithRole(who));
  const projectId = await addProjectRow("Closed");
  await addScheduleRow(projectId, "2026-12-01", everyDay, "09:00");
  expect((await outsider.from("project_schedules").select("*")).data ?? []).toEqual([]);
  expect((await outsider.rpc("projects_overview")).data).toBeNull();
  expect((await outsider.rpc("project_meetings", { p_project_id: projectId })).data ?? []).toEqual([]);
  const row = { project_id: projectId, effective_from: addDays(todayIn(zone), 1), weekdays: [1], start_time: "09:00" };
  expect((await outsider.from("project_schedules").insert(row)).error?.code).toBe("42501");
  for (const reason of [undefined, "Holiday"]) {
    expect((await start(outsider, projectId, todayIn(zone), reason)).error?.code).toBe("42501");
  }
  expect((await save(outsider, projectId, [1], "10:00")).error?.code).toBe("42501");
  expect(await todayFor(projectId)).toMatchObject({ status: "not_started", start_time: "09:00" });
});
