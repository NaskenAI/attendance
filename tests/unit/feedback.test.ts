import { describe, expect, it } from "vitest";
import { browserSummary, claudePrompt, feedbackPage, screenshotLimit, screenshotProblem, type Feedback } from "@/lib/feedback";

describe("the page someone came from", () => {
  it("is a path on this site, without the query", () => {
    expect(feedbackPage("/my/attendance")).toBe("/my/attendance");
    expect(feedbackPage("/projects/42/reviews?from=2026-01-01#who")).toBe("/projects/42/reviews");
    expect(feedbackPage("/")).toBe("/");
  });

  it("rejects other sites and anything that isn't a plain path", () => {
    for (const value of ["https://evil.example/my", "//evil.example", "/\\evil.example", "javascript:alert(1)", "my/attendance", "/a b", "/<script>", `/${"a".repeat(200)}`, 42, null]) {
      expect(feedbackPage(value), String(value)).toBeNull();
    }
  });
});

const request: Feedback = {
  id: "1",
  kind: "bug",
  title: "Priya Example can't save her report",
  details: "Priya pressed Save. Write to priya.example@gmail.com if needed. Example said it was slow.",
  impact: "blocks",
  page: "/my/project/reports",
  app_version: "abc1234",
  time_zone: "Asia/Kolkata",
  browser: "Chrome 142 on macOS",
  has_screenshot: false,
  status: "new",
  status_reason: null,
  fixed_in: null,
  fixed_on: null,
  sender_role: "employee",
  created_at: "2026-12-17T10:00:00Z",
  updated_at: "2026-12-17T10:00:00Z",
  mine: false,
  unseen: false,
  sender: "Priya Example",
  sender_id: "2",
  last_reply: null,
};

describe("Copy for Claude Code", () => {
  it("has everything needed, and never the sender's name or an email address", () => {
    const prompt = claudePrompt(request);
    expect(prompt.split("\n")[0]).toBe("Fix this bug in the Attendance app");
    for (const part of ["Impact: Blocks me", "Page: /my/project/reports", "App version: abc1234", "Time zone: Asia/Kolkata", "Browser: Chrome 142 on macOS", "Sent by: an employee"]) {
      expect(prompt).toContain(part);
    }
    expect(prompt).not.toMatch(/priya|@gmail/i);
    expect(prompt.endsWith("Work on main in a new branch, add tests, open a pull request, and don't merge it.")).toBe(true);
  });

  it("asks for a feature from a manager's idea", () => {
    const prompt = claudePrompt({ ...request, kind: "idea", sender_role: "manager", details: null });
    expect(prompt.split("\n")[0]).toBe("Build this feature in the Attendance app");
    expect(prompt).toContain("Sent by: a manager");
    expect(prompt).toContain("Details: None given");
  });
});

describe("the screenshot", () => {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0]);

  it("is one PNG or JPEG of 5 MB or less", () => {
    expect(screenshotProblem({ type: "image/png", size: 1000 }, png)).toBeNull();
    expect(screenshotProblem({ type: "image/jpeg", size: screenshotLimit }, jpeg)).toBeNull();
    expect(screenshotProblem({ type: "image/png", size: screenshotLimit + 1 }, png)).toBe("Choose an image of 5 MB or less");
    expect(screenshotProblem({ type: "image/gif", size: 1000 }, png)).toBe("Choose a PNG or JPEG image");
    expect(screenshotProblem({ type: "image/svg+xml", size: 1000 }, png)).toBe("Choose a PNG or JPEG image");
  });

  it("must really be that kind of image", () => {
    expect(screenshotProblem({ type: "image/png", size: 1000 }, jpeg)).toBe("This file isn't a PNG or JPEG image");
    expect(screenshotProblem({ type: "image/jpeg", size: 1000 }, new TextEncoder().encode("<html>"))).toBe("This file isn't a PNG or JPEG image");
    expect(screenshotProblem({ type: "image/png", size: 0 }, png)).toBe("This file isn't a PNG or JPEG image");
  });
});

describe("the browser", () => {
  it("is named in a few words", () => {
    expect(browserSummary("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36")).toBe("Chrome 142 on macOS");
    expect(browserSummary("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36 Edg/142.0.0.0")).toBe("Edge 142 on Windows");
    expect(browserSummary("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1")).toBe("Safari 18 on iOS");
    expect(browserSummary("Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0")).toBe("Firefox 133 on Linux");
    expect(browserSummary("curl/8")).toBe("Another browser on another system");
  });
});
