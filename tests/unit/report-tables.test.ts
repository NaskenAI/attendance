import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { toCsv, toXlsx } from "@/lib/export";
import type { AttendanceReport, ReportEmployee, ReportGroup } from "@/lib/report";
import { employeesTable, historyTable, meetingsTable, projectsTable, registerTable, weeklyTable } from "@/lib/report-tables";

const employee = (values: Partial<ReportEmployee>): ReportEmployee => ({
  id: "e", full_name: "Asha", employee_id: null, project_name: "Website", archived: false, expected: 0, attended: 0,
  missed: 0, percent: null, low: false, threshold: 75, attended_at: [], missed_at: [], ...values,
});
const totals = { scheduled: 3, held: 2, cancelled: 1, not_recorded: 0, expected: 3, attended: 2, average_attended: 1, percent: 66.7 };
const group = (key: string, project_name: string | null = null): ReportGroup => ({ key, project_name, ...totals });
const report: AttendanceReport = {
  project: { id: "p", name: "Website", timezone: "Asia/Kolkata", threshold: 75 },
  from: null, to: null,
  figures: { ...totals, low: 1 },
  meetings: [
    { id: "x", project_name: "Website", timezone: "Asia/Kolkata", meeting_date: "2026-12-06", start_time: "09:00", name: "6 Dec 2026, 9:00 am", expected: 1, attended: 1, percent: 100, notes: null },
    { id: "y", project_name: "Website", timezone: "Asia/Kolkata", meeting_date: "2026-12-07", start_time: "14:00", name: "Planning", expected: 2, attended: 1, percent: 50, notes: "One\nTwo" },
  ],
  gaps: [{ project_name: "Website", timezone: "Asia/Kolkata", meeting_date: "2026-12-07", start_time: "09:00", status: "cancelled", cancel_reason: "Holiday" }],
  weeks: [group("2026-11-30")],
  months: [],
  projects: [group("p", "Website")],
  employees: [
    employee({ id: "new", full_name: "New" }),
    employee({ id: "all", full_name: "Zoya", employee_id: "E2", expected: 1, attended: 1, percent: 100, attended_at: [2] }),
    employee({ id: "low", full_name: "Ben", archived: true, expected: 2, attended: 1, missed: 1, percent: 50, low: true, attended_at: [1], missed_at: [2] }),
  ],
};

describe("tables", () => {
  it("lists employees by attendance, lowest first and those without meetings last", () => {
    expect(employeesTable(report).rows).toEqual([
      ["Ben (archived)", null, 50, "Low", 2, 1, 1],
      ["Zoya", "E2", 100, null, 1, 1, 0],
      ["New", null, null, null, 0, 0, 0],
    ]);
  });

  it("puts cancelled dates among the meetings, without attendance, and adds notes", () => {
    expect(meetingsTable(report).rows).toEqual([
      ["6 Dec 2026, 9:00 am", "6 Dec 2026", "9:00 am", "Held", 1, 1, 100, null],
      ["7 Dec 2026, 9:00 am", "7 Dec 2026", "9:00 am", "Cancelled: Holiday", null, null, null, null],
      ["Planning", "7 Dec 2026", "2:00 pm", "Held", 1, 2, 50, "One\nTwo"],
    ]);
    expect(meetingsTable(report, false).columns).not.toContain("Discussion notes");
    expect(meetingsTable(report).columns).toContain("Time (Kolkata time)");
    for (const table of [meetingsTable(report, false), meetingsTable({ ...report, project: null }, false)]) {
      expect(table.footer?.map((row) => row.length)).toEqual([table.columns.length, table.columns.length]);
    }
  });

  it("marks the register, with blanks for those not expected", () => {
    expect(registerTable(report)).toMatchObject({
      columns: ["Employee", "Employee ID", "6 Dec 2026, 9:00 am Kolkata time", "Planning (7 Dec 2026, 2:00 pm Kolkata time)"],
      rows: [["Ben (archived)", null, "Attended", "Missed"], ["New", null, null, null], ["Zoya", "E2", null, "Attended"]],
      footer: [["Attended", null, 1, 1]],
    });
  });

  it("names the project on every row when there are several", () => {
    const all = { ...report, project: null };
    expect(employeesTable(all).rows[0]).toEqual(["Ben (archived)", null, "Website", 50, "Low", 2, 1, 1]);
    expect(projectsTable(all).rows).toEqual([["Website", 3, 2, 1, 0, 2, 1, 66.7]]);
    // One heading cannot name several timezones, so each time does.
    expect(meetingsTable(all).columns).toContain("Time");
    expect(meetingsTable(all).rows[0]).toContain("9:00 am Kolkata time");
    expect(weeklyTable(all).rows[0][0]).toBe("30 Nov – 6 Dec 2026");
  });

  it("lists an employee's own meetings, newest first", () => {
    const one = { ...report, employees: [report.employees[2]] };
    expect(historyTable(one)).toMatchObject({
      columns: ["Meeting", "Date", "Time (Kolkata time)", "Attendance"],
      rows: [["Planning", "7 Dec 2026", "2:00 pm", "Missed"], ["6 Dec 2026, 9:00 am", "6 Dec 2026", "9:00 am", "Attended"]],
      ids: ["y", "x"],
    });
  });
});

describe("exports", () => {
  const table = {
    columns: ["Employee", "=HYPERLINK(1)"],
    rows: [
      ["=1+1", "+91 80"], ["-2", "@SUM(A1)"], ["\t=1", " =1"],
      ['Rao, "Ash"', "3 of 4"], ["ಆಶಾ", null], ["Plain - name", -1.5], ["=cmd()\nSecond line", "-"],
    ],
    footer: [["Total", 2]],
  };

  it("writes CSV that cannot run formulas, even from notes with several lines", () => {
    expect(toCsv(table)).toBe(
      "﻿" +
        ["Employee,'=HYPERLINK(1)", "'=1+1,'+91 80", "'-2,'@SUM(A1)", "'\t=1,' =1", '"Rao, ""Ash""",3 of 4', "ಆಶಾ,", "Plain - name,-1.5", '"\'=cmd()\nSecond line",\'-', "Total,2", ""].join("\r\n"),
    );
  });

  it("writes Excel files with text as text, numbers as numbers and no formulas", async () => {
    const files = unzipSync(new Uint8Array(await toXlsx(table)));
    const sheet = strFromU8(files["xl/worksheets/sheet1.xml"]);
    const everything = Object.values(files).map((file) => strFromU8(file)).join("");
    expect(sheet).not.toMatch(/<f[ >]/);
    expect(sheet).toContain("<v>-1.5</v>");
    for (const text of ["=1+1", "Second line", "ಆಶಾ", "Rao, "]) expect(everything).toContain(text);
  });
});
