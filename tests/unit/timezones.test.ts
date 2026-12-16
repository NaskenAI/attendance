import { expect, it } from "vitest";
import { currentTimeZoneName, isTimeZone, timeZoneNames } from "@/lib/timezones";

it("offers current names without duplicates", () => {
  const names = timeZoneNames();
  expect(names).toContain("Asia/Kolkata");
  expect(names).not.toContain("Asia/Calcutta");
  expect(new Set(names).size).toBe(names.length);
  expect(currentTimeZoneName("Asia/Calcutta")).toBe("Asia/Kolkata");
});

it("accepts only zone names", () => {
  expect(isTimeZone("Asia/Kolkata")).toBe(true);
  for (const name of ["", "+05:30", "Mars/Base"]) expect(isTimeZone(name)).toBe(false);
});
