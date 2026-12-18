import { describe, expect, it } from "vitest";
import { describeChanges, parseAuditFilters, startOfDayInIndia } from "@/lib/audit";
import { formatDay } from "@/lib/dates";

describe("parseAuditFilters", () => {
  it("keeps valid filters and ignores the rest", () => {
    expect(parseAuditFilters({ actor: "system", action: "employee.edited", from: "2026-12-01", before: "40" })).toEqual({
      actor: "system",
      action: "employee.edited",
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
  it("lists only the employee details that changed", () => {
    const before = { full_name: "Asha", phone: null, updated_at: "1" };
    const after = { full_name: "Asha Rao", phone: "123", updated_at: "2" };
    expect(describeChanges("employee.edited", before, after)).toEqual(["Name: Asha changed to Asha Rao", "Phone: empty changed to 123"]);
  });

  it("describes edited and deleted meetings", () => {
    const meeting = { meeting_date: "2026-12-03", start_time: "09:30:00", name: "Planning", status: "held" };
    expect(describeChanges("meeting.edited", { ...meeting, status: "cancelled" }, { ...meeting, name: "Review", start_time: "14:00:00" })).toEqual([
      "Name: Planning changed to Review",
      "Time: 3 Dec 2026, 9:30 am changed to 3 Dec 2026, 2:00 pm",
      "Changed from cancelled to held",
    ]);
    expect(describeChanges("meeting.deleted", { ...meeting, attended: 4 }, null)).toEqual([
      "Planning (3 Dec 2026, 9:30 am): 4 attended",
    ]);
  });

  it("says nothing about details that were removed", () => {
    expect(describeChanges("employee.edited", null, null)).toEqual([]);
    expect(describeChanges("meeting.notes_edited", null, null)).toEqual([]);
  });
});

describe("leaving and retention in the log", () => {
  it("says the last day, the new label and the number of years", () => {
    expect(describeChanges("employee.left", null, { last_day: "2026-11-30" })).toEqual(["Last working day: " + formatDay("2026-11-30")]);
    expect(describeChanges("employee.erased", null, { name: "Former employee #3" })).toEqual(["Now shown as Former employee #3"]);
    expect(describeChanges("retention.changed", { years: null }, { years: 7 })).toEqual(["Kept for ever changed to 7 years"]);
  });
});
