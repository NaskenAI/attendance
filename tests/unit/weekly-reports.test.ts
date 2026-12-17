import { expect, it } from "vitest";
import { weeklyReportsTable, type GridProject } from "@/lib/weekly-reports";

const project = (name: string, weeks: GridProject["employees"][number]["weeks"]): GridProject => ({
  id: name, name, weekly_reports: true, weeks: Object.keys(weeks),
  employees: [{ id: name, full_name: `${name} person`, employee_id: "E1", archived: name === "B", weeks }],
});

it("lists every project's weeks as one table, oldest first", () => {
  const grid = {
    from: null, to: null,
    projects: [
      project("A", { "2026-12-14": { status: "due", report_id: null }, "2026-12-07": { status: "late", report_id: "r" } }),
      project("B", { "2026-11-30": { status: "missing", report_id: null } }),
    ],
  };
  expect(weeklyReportsTable(grid, true)).toEqual({
    columns: ["Employee", "Employee ID", "Project", "30 Nov – 6 Dec 2026", "7–13 Dec 2026", "14–20 Dec 2026"],
    rows: [
      ["A person", "E1", "A", null, "Late", "Not written yet"],
      ["B person (archived)", "E1", "B", "Missing", null, null],
    ],
  });
  expect(weeklyReportsTable(grid, false).columns).not.toContain("Project");
});
