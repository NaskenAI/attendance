import { expect, it } from "vitest";
import { oneAddress } from "@/lib/one-address";

it("sends pages at any other address to the one where sign-in works, but not /api", () => {
  const [rule] = oneAddress("https://attendance.example.org");
  expect(rule.destination).toBe("https://attendance.example.org/:path");
  expect(rule.permanent).toBe(false);
  const isOurs = new RegExp(`^${rule.missing[0].value}$`);
  expect(isOurs.test("attendance.example.org")).toBe(true);
  expect(isOurs.test("attendance-abc.vercel.app")).toBe(false);
  expect(isOurs.test("attendanceXexample.org")).toBe(false);
  const covers = (path: string) => new RegExp(`^${rule.source.replace(":path", "")}$`).test(path);
  for (const path of ["/", "/sign-in", "/projects/1/work", "/apiary"]) expect(covers(path)).toBe(true);
  for (const path of ["/api/cron/emails", "/api/webhooks/resend", "/_next/static/a.js"]) expect(covers(path)).toBe(false);
});

it("does nothing without an address", () => {
  expect(oneAddress(undefined)).toEqual([]);
});
