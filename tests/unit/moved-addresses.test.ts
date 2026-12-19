import { describe, expect, it } from "vitest";
import { movedAddress } from "@/lib/addresses";

describe("an employee's reviews and weekly reports moved into their project", () => {
  it("moves the old addresses, with whatever follows them", () => {
    expect(movedAddress("/my/reviews")).toBe("/my/project/reviews");
    expect(movedAddress("/my/reviews/request")).toBe("/my/project/reviews/request");
    expect(movedAddress("/my/reports")).toBe("/my/project/reports");
    expect(movedAddress("/my/reports/2027-01-04")).toBe("/my/project/reports/2027-01-04");
    expect(movedAddress("/my/reports/team?x=1")).toBe("/my/project/reports/team?x=1");
    expect(movedAddress("/my/reviews#github")).toBe("/my/project/reviews#github");
  });

  it("leaves every other address alone", () => {
    for (const href of ["/", "/work/abc", "/my/attendance", "/my/reviewsx", "/my/project/reviews", "/projects/x/reports", "/reports"]) {
      expect(movedAddress(href)).toBe(href);
    }
  });
});
