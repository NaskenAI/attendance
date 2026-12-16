import { expect, it } from "vitest";
import { formatDate } from "@/lib/dates";

it("formats dates the Indian way in the given timezone", () => {
  expect(formatDate("2026-12-16T10:00:00Z")).toBe("16 Dec 2026");
  expect(formatDate("2026-09-05T10:00:00Z")).toBe("5 Sep 2026");
  // 19:00 UTC is already the next day in India.
  expect(formatDate("2026-12-31T19:00:00Z")).toBe("1 Jan 2027");
  expect(formatDate("2026-12-31T19:00:00Z", "UTC")).toBe("31 Dec 2026");
});
