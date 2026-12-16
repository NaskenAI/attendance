import { describe, expect, it } from "vitest";
import { describeChanges, parseAuditFilters, startOfDayInIndia } from "@/lib/audit";

describe("parseAuditFilters", () => {
  it("keeps valid filters and ignores the rest", () => {
    expect(parseAuditFilters({ actor: "system", action: "student.edited", from: "2026-12-01", before: "40" })).toEqual({
      actor: "system",
      action: "student.edited",
      from: "2026-12-01",
      before: 40,
    });
    const bad = { actor: "x", action: "constructor", from: "2026-02-31", to: ["2026-01-01", "x"], before: "-1" };
    expect(Object.values(parseAuditFilters(bad)).every((value) => value === undefined)).toBe(true);
    expect(parseAuditFilters({ actor: "", action: "", from: "", to: "" }).actor).toBeUndefined();
  });
});

it("starts a day at midnight in India", () => {
  expect(startOfDayInIndia("2026-12-16")).toBe("2026-12-15T18:30:00.000Z");
  expect(startOfDayInIndia("2026-12-31", 1)).toBe("2026-12-31T18:30:00.000Z");
});

describe("describeChanges", () => {
  it("lists only the student details that changed", () => {
    const before = { full_name: "Asha", phone: null, updated_at: "1" };
    const after = { full_name: "Asha Rao", phone: "123", updated_at: "2" };
    expect(describeChanges("student.edited", before, after)).toEqual(["Name: Asha → Asha Rao", "Phone: empty → 123"]);
  });

  it("describes marks and deleted sessions", () => {
    expect(describeChanges("attendance.marked", null, { status: "present" })).toEqual(["not marked → present"]);
    expect(describeChanges("attendance.cleared", { status: "absent" }, null)).toEqual(["absent → not marked"]);
    const session = { session_date: "2026-12-03", start_time: null, label: "Lab", present: 4, absent: 1 };
    expect(describeChanges("session.deleted", session, null)).toEqual(["3 Dec 2026, Lab: 4 present, 1 absent"]);
  });

  it("says nothing about details that were removed", () => {
    expect(describeChanges("student.edited", null, null)).toEqual([]);
    expect(describeChanges("attendance.changed", null, null)).toEqual([]);
  });
});
