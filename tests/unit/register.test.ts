import { describe, expect, it } from "vitest";
import { needsAttention } from "@/lib/attention";
import { describeMark, monthLabels, type Register, type RegisterPerson } from "@/lib/register";
import type { GridProject, WeekStatus } from "@/lib/weekly-reports";

const person = (full_name: string, percent: number | null, more: Partial<RegisterPerson> = {}): RegisterPerson => ({
  id: full_name, full_name, employee_id: null, archived: false, marks: [], attended: 1, expected: 4, percent,
  low: percent !== null && percent < 75, ...more,
});
const register = (...people: RegisterPerson[]): Register => ({ threshold: 75, meetings: [], people });
const weeks = ["2026-12-07", "2026-11-30"];
const reports = (people: Record<string, WeekStatus[]>): GridProject => ({
  id: "p", name: "Project", weekly_reports: true, weeks,
  employees: Object.entries(people).map(([full_name, statuses]) => ({
    id: full_name, full_name, employee_id: null, archived: full_name === "Gone",
    weeks: Object.fromEntries(statuses.map((status, index) => [weeks[index], { status, report_id: status === "late" ? "r1" : null }])),
  })),
});

describe("needs attention", () => {
  it("lists low attendance, then missing, late and reopened reports, worst first", () => {
    const items = needsAttention(
      register(person("Ben", 50), person("Asha", 25), person("Fine", 75), person("New", null), person("Gone", 0, { archived: true })),
      reports({ One: ["missing", "submitted"], Two: ["missing", "missing"], Tardy: ["late"], Again: ["reopened"], Busy: ["draft", "due"], Gone: ["missing"] }),
      weeks,
    );
    expect(items.map(({ name, reason, tone }) => [name, reason, tone])).toEqual([
      ["Asha", "25% attendance: 1 of the last 4 meetings", "danger"],
      ["Ben", "50% attendance: 1 of the last 4 meetings", "danger"],
      ["Two", "2 reports missing, the latest for 7–13 Dec 2026", "danger"],
      ["One", "Report missing for 7–13 Dec 2026", "danger"],
      ["Tardy", "Report late for 7–13 Dec 2026", "danger"],
      ["Again", "Report reopened for 7–13 Dec 2026", "warn"],
    ]);
    expect(items[4].href).toBe("/reports/weekly/r1");
  });

  it("is empty when all is well", () => {
    expect(needsAttention(register(person("Fine", 100)), undefined, [])).toEqual([]);
  });
});

describe("the register", () => {
  it("describes each mark in words", () => {
    const meeting = { day: "2026-12-09", start_time: "19:30", cancelled: false };
    expect(describeMark(meeting, "attended")).toBe("Wed 9 Dec, 7:30 pm: attended");
    expect(describeMark(meeting, "not_expected")).toBe("Wed 9 Dec, 7:30 pm: not expected");
    expect(describeMark({ ...meeting, cancelled: true }, "not_expected")).toBe("Wed 9 Dec, 7:30 pm: cancelled, not expected");
  });

  it("names the month only where it changes", () => {
    const days = ["2025-12-30", "2025-12-31", "2026-01-02", "2026-12-01"];
    expect(monthLabels(days.map((day) => ({ day, start_time: "09:00", cancelled: false })))).toEqual(["Dec", null, "Jan", "Dec"]);
  });
});
