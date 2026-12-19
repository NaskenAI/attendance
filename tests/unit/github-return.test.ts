import { describe, expect, it } from "vitest";
import { githubInstructions, githubMessage, githubResultAddress, githubReturnPage } from "@/lib/github-return";

describe("where connecting GitHub returns to", () => {
  it("allows only the employee's own pages from the list: the Reviews tab, Request a review and Settings", () => {
    expect(githubReturnPage("/my/project/reviews")).toBe("/my/project/reviews");
    expect(githubReturnPage("/my/project/reviews/request")).toBe("/my/project/reviews/request");
    expect(githubReturnPage("/settings")).toBe("/settings");
  });

  it("sends anything else, including the old My attendance, to their project's Reviews tab", () => {
    for (const page of ["/my/attendance", "/my/project", "/managers", "https://example.com/my/project/reviews", "//example.com", "/my/project/reviews/../../managers", "/my/project/reviews?x=1", "", null, undefined, 3]) {
      expect(githubReturnPage(page)).toBe("/my/project/reviews");
    }
  });

  it("adds the result, and opens the pages with the connection at it", () => {
    expect(githubResultAddress("/my/project/reviews", "connected")).toBe("/my/project/reviews?github=connected#github");
    expect(githubResultAddress("/settings", "taken")).toBe("/settings?github=taken#github");
    expect(githubResultAddress("/my/project/reviews/request", "cancelled")).toBe("/my/project/reviews/request?github=cancelled");
  });

  it("shows a message only for a known result", () => {
    expect(githubMessage("failed")).toBe("GitHub was not connected. Try again.");
    expect(githubMessage("<script>")).toBeNull();
    expect(githubMessage(["connected"])).toBeNull();
  });

  it("tells people to connect from their project's Reviews tab or Settings", () => {
    expect(githubInstructions("https://app.example")).toContain('open Reviews in your project (or Settings) and click "Connect GitHub"');
  });
});
