import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AttendanceReport } from "@/lib/report";
import { addEmployeeRow, addMeetingRow, addProjectRow, addScheduleRow, createManager, tick } from "../helpers/project-data";
import { apiClient, createUserWithRole, db, sql } from "../helpers/database";

type Api = ReturnType<typeof apiClient>;
let api: Api;
let projectId: string;
const employees: Record<string, string> = {};

async function report(from?: string, to?: string, options: { employee?: string; notes?: boolean; project?: string } = {}) {
  const { data, error } = await api.rpc("attendance_report", {
    p_project_id: options.project ?? projectId,
    p_period: from || to ? "custom" : "all",
    p_from: from,
    p_to: to,
    p_employee_id: options.employee,
    p_include_notes: options.notes,
  });
  if (error) throw error;
  return data as unknown as AttendanceReport;
}
const named = (data: AttendanceReport, name: string) => data.employees.find((employee) => employee.full_name === name)!;
const groups = (list: AttendanceReport["weeks"]) =>
  list.map(({ key, held, expected, attended, percent }) => [key, held, expected, attended, percent]);

/*
 * Meetings, with one letter per employee (Y ticked, n not ticked, . not expected):
 *                            Asha  Ben  Late  Gone
 *   Fri 26 Jun                Y     n    .     Y
 *   Mon 29 Jun                Y     n    .     n     same week as 1 July
 *   Wed  1 Jul  09:00         n     Y    Y     n     Late joins this day
 *   Wed  1 Jul  14:00 Lab     Y     Y    n     n     Gone leaves this day
 *   Sun  5 Jul                Y     n    n     .     last day of that week
 *   Mon  6 Jul                Y     n    Y     .     first day of the next
 *   Fri 31 Jul                n     n    n     .     nobody came
 *   Sat  1 Aug                Y     Y    Y     .     same week, next month
 */
const plan: [date: string, options: { time?: string; name?: string; notes?: string }, ticks: string][] = [
  ["2026-06-26", {}, "Yn.Y"],
  ["2026-06-29", {}, "Yn.n"],
  ["2026-07-01", {}, "nYYn"],
  ["2026-07-01", { time: "14:00", name: "Lab", notes: "=1+1\nSecond line" }, "YYnn"],
  ["2026-07-05", {}, "Ynn."],
  ["2026-07-06", {}, "YnY."],
  ["2026-07-31", {}, "nnn."],
  ["2026-08-01", {}, "YYY."],
];

beforeAll(async () => {
  api = apiClient(await createManager());
  projectId = await addProjectRow("Report test", { threshold: 60 });
  employees.Asha = await addEmployeeRow(projectId, "Asha");
  employees.Ben = await addEmployeeRow(projectId, "Ben");
  // 00:30 on 1 July in India, which is still 30 June in UTC.
  employees.Late = await addEmployeeRow(projectId, "Late", { added: "2026-06-30T19:00:00Z" });
  employees.Gone = await addEmployeeRow(projectId, "Gone", { archived: "2026-07-01T12:00:00Z" });
  const order = [employees.Asha, employees.Ben, employees.Late, employees.Gone];
  for (const [date, options, letters] of plan) {
    const meeting = await addMeetingRow(projectId, date, options);
    for (const [index, letter] of [...letters].entries()) if (letter === "Y") await tick(meeting, order[index]);
  }
});
afterAll(() => db.end());

describe("all time", () => {
  it("counts expected, attended and missed, from joining to archiving", async () => {
    const data = await report();
    const totals = Object.fromEntries(
      data.employees.map((e) => [e.full_name, [e.expected, e.attended, e.missed, e.percent, e.low]]),
    );
    expect(totals).toEqual({
      Asha: [8, 6, 2, 75, false],
      Ben: [8, 3, 5, 37.5, true],
      Late: [6, 3, 3, 50, true],
      Gone: [4, 1, 3, 25, true],
    });
    expect(data.figures).toMatchObject({ held: 8, expected: 26, attended: 13, percent: 50, average_attended: 1.6, low: 3 });
  });

  it("lists meetings in order, with two on one day kept apart", async () => {
    expect((await report()).meetings.map((m) => [m.meeting_date, m.start_time, m.attended, m.expected, m.percent])).toEqual([
      ["2026-06-26", "09:00", 2, 3, 66.7],
      ["2026-06-29", "09:00", 1, 3, 33.3],
      ["2026-07-01", "09:00", 2, 4, 50],
      ["2026-07-01", "14:00", 2, 4, 50],
      ["2026-07-05", "09:00", 1, 3, 33.3],
      ["2026-07-06", "09:00", 2, 3, 66.7],
      ["2026-07-31", "09:00", 0, 3, 0],
      ["2026-08-01", "09:00", 3, 3, 100],
    ]);
  });

  it("keeps weeks whole across months, and splits months at their boundaries", async () => {
    const data = await report();
    expect(groups(data.weeks)).toEqual([
      ["2026-06-22", 1, 3, 2, 66.7],
      ["2026-06-29", 4, 14, 6, 42.9],
      ["2026-07-06", 1, 3, 2, 66.7],
      ["2026-07-27", 2, 6, 3, 50],
    ]);
    expect(groups(data.months)).toEqual([
      ["2026-06-01", 2, 6, 3, 50],
      ["2026-07-01", 5, 17, 7, 41.2],
      ["2026-08-01", 1, 3, 3, 100],
    ]);
  });

  it("includes notes only when asked", async () => {
    expect((await report()).meetings[3].notes).toBeNull();
    expect((await report(undefined, undefined, { notes: true })).meetings[3].notes).toBe("=1+1\nSecond line");
  });
});

describe("periods", () => {
  it("include both end dates and nothing outside them", async () => {
    const july = await report("2026-07-01", "2026-07-31");
    expect(july.figures.held).toBe(5);
    expect(named(july, "Asha")).toMatchObject({ expected: 5, attended: 3 });
    // Only the part of the week inside the period counts.
    expect(groups(july.weeks)[0]).toEqual(["2026-06-29", 3, 11, 5, 45.5]);
    const after = await report("2026-07-02", "2026-07-31");
    expect(after.employees.map((e) => e.full_name).sort()).toEqual(["Asha", "Ben", "Late"]);
  });

  it("show active employees with no percentage when nothing was held", async () => {
    const empty = await report("2026-05-01", "2026-05-31");
    expect(empty.figures).toMatchObject({ held: 0, scheduled: 0, percent: null, average_attended: null });
    expect(named(empty, "Asha")).toMatchObject({ expected: 0, percent: null, low: false });
  });

  it.each([
    // Wednesday 1 July, when both the week and the month have a boundary near.
    ["this-week", "2026-07-01", "2026-06-29", "2026-07-05"],
    ["last-week", "2026-07-01", "2026-06-22", "2026-06-28"],
    ["this-week", "2026-07-05", "2026-06-29", "2026-07-05"],
    ["this-week", "2027-01-01", "2026-12-28", "2027-01-03"],
    ["this-month", "2028-02-10", "2028-02-01", "2028-02-29"],
    ["last-month", "2027-01-31", "2026-12-01", "2026-12-31"],
    ["last-month", "2026-03-31", "2026-02-01", "2026-02-28"],
    ["project-start", "2026-07-01", "2026-05-04", null],
    ["all", "2026-07-01", null, null],
  ])("%s on %s is %s to %s", async (period, today, from, to) => {
    const [row] = await sql(
      "select from_date::text, to_date::text from private.report_period($1, null, null, $2, '2026-05-04')",
      [period, today],
    );
    expect(row).toEqual({ from_date: from, to_date: to });
  });

  it("leave out meetings that have not happened yet", async () => {
    const future = await addProjectRow("Future meeting");
    await addEmployeeRow(future, "Asha");
    await addMeetingRow(future, "2099-01-01");
    expect((await report(undefined, undefined, { project: future })).figures.held).toBe(0);
  });
});

describe("agreement with the register", () => {
  const periods = [[], ["2026-06-29", "2026-07-05"], ["2026-07-01", "2026-07-31"], ["2026-08-01", "2026-08-31"]];
  it.each(periods)("every figure matches a count of the register (%s to %s)", async (from?: string, to?: string) => {
    const data = await report(from, to);
    const sum = <T>(list: T[], pick: (item: T) => number) => list.reduce((total, item) => total + pick(item), 0);
    for (const e of data.employees) {
      expect([e.attended, e.missed, e.expected]).toEqual([
        e.attended_at.length, e.missed_at.length, e.attended_at.length + e.missed_at.length,
      ]);
    }
    data.meetings.forEach((meeting, index) => {
      const attended = data.employees.filter((e) => e.attended_at.includes(index + 1)).length;
      const missed = data.employees.filter((e) => e.missed_at.includes(index + 1)).length;
      expect([meeting.attended, meeting.expected]).toEqual([attended, attended + missed]);
    });
    for (const list of [data.weeks, data.months, data.projects, data.employees]) {
      expect(sum<{ attended: number }>(list, (item) => item.attended)).toBe(data.figures.attended);
      expect(sum<{ expected: number }>(list, (item) => item.expected)).toBe(data.figures.expected);
    }
    expect(sum(data.weeks, (week) => week.held)).toBe(data.figures.held);
    expect(sum(data.months, (month) => month.held)).toBe(data.meetings.length);
  });
});

it("reports one employee with the same figures as the project report", async () => {
  const one = await report(undefined, undefined, { employee: employees.Ben });
  expect(one.employees).toEqual([named(await report(), "Ben")]);
});

it("covers all projects at once, each with its own threshold", async () => {
  const strict = await addProjectRow("Strict", { threshold: 90 });
  await tick(await addMeetingRow(strict, "2026-07-01"), await addEmployeeRow(strict, "Solo"));
  const { data } = await api.rpc("attendance_report", { p_period: "custom", p_from: "2026-07-01", p_to: "2026-07-31" });
  const all = data as unknown as AttendanceReport;
  expect(all.project).toBeNull();
  const { key, ...mine } = all.projects.find((group) => group.key === projectId)!;
  expect(key).toBe(projectId);
  expect(mine).toMatchObject({ held: 5, expected: 17, attended: 7 });
  expect(all.projects.find((group) => group.key === strict)).toMatchObject({ held: 1, attended: 1 });
  expect(all.employees.find((e) => e.id === employees.Ben)).toMatchObject({ low: true, threshold: 60 });
});

it.each(["pending", "rejected", "revoked", "signed out"] as const)("gives nothing to a user who is %s", async (who) => {
  const outsider = apiClient(who === "signed out" ? undefined : await createUserWithRole(who));
  for (const params of [{ p_project_id: projectId }, {}, { p_project_id: projectId, p_include_notes: true }]) {
    const { data } = await outsider.rpc("attendance_report", params);
    expect(data).toBeNull();
  }
});

it("says which timezone each time is in", async () => {
  const projectId = await addProjectRow("London", { timezone: "Europe/London" });
  await addScheduleRow(projectId, "2026-07-01", [1, 2, 3, 4, 5, 6, 7], "09:00");
  await addMeetingRow(projectId, "2026-07-01");
  const { data } = await api.rpc("attendance_report", {
    p_project_id: projectId, p_period: "custom", p_from: "2026-07-01", p_to: "2026-07-02",
  });
  expect(data).toMatchObject({
    project: { timezone: "Europe/London" },
    meetings: [{ timezone: "Europe/London" }],
    gaps: [{ meeting_date: "2026-07-02", timezone: "Europe/London" }],
  });
});
