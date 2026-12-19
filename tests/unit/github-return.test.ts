import { describe, expect, it } from "vitest";
import { githubMessage, githubResultAddress, githubReturnPage } from "@/lib/github-return";

describe("where connecting GitHub returns to", () => {
  it("allows only the employee's own pages from the list", () => {
    expect(githubReturnPage("/my/reviews")).toBe("/my/reviews");
    expect(githubReturnPage("/my/reviews/request")).toBe("/my/reviews/request");
    expect(githubReturnPage("/my/project")).toBe("/my/project");
  });

  it("sends anything else to My attendance", () => {
    for (const page of ["/managers", "https://example.com/my/reviews", "//example.com", "/my/reviews/../../managers", "/my/reviews?x=1", "", null, undefined, 3]) {
      expect(githubReturnPage(page)).toBe("/my/attendance");
    }
  });

  it("adds the result, and keeps My attendance at its GitHub section", () => {
    expect(githubResultAddress("/my/reviews", "connected")).toBe("/my/reviews?github=connected");
    expect(githubResultAddress("/my/attendance", "taken")).toBe("/my/attendance?github=taken#github");
    expect(githubResultAddress("/my/project", "cancelled")).toBe("/my/project?github=cancelled");
  });

  it("shows a message only for a known result", () => {
    expect(githubMessage("failed")).toBe("GitHub was not connected. Try again.");
    expect(githubMessage("<script>")).toBeNull();
    expect(githubMessage(["connected"])).toBeNull();
  });
});
