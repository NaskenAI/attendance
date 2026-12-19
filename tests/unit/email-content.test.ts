import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { digestEmail, emailColours, reminderEmail, submissionEmail, type DigestPerson, type WaitingEmail } from "@/lib/email-content";

const appUrl = "https://attendance.example.com";
const email: WaitingEmail = {
  id: "1", kind: "digest", recipient: "a@example.com", to_admin: true, project_id: "p", project_name: "Demo <b>",
  week_start: "2026-12-07", due_on: "2026-12-14", report_id: "r1", author: "Asha\nMissing (0)", late: true,
};
const person = (full_name: string, more: Partial<DigestPerson> = {}): DigestPerson => ({
  full_name, status: "submitted", late: false, report_id: `id-${full_name}`, done: "Work", next_steps: "", blockers: null, summary: null, ...more,
});
const people = [
  person("Asha", {
    done: `<script>alert("x")</script>\n== Missing ==`,
    summary: { bullets: [{ text: "Added <i>export</i>", sources: [{ label: "x", url: "https://github.com/x" }] }] },
  }),
  person("Ben", { status: "late", late: true }),
  person("Chen", { status: "missing", late: null, report_id: null, done: null }),
  person("Dee", { status: "reopened", late: null, report_id: null, done: null }),
];

it("lists who submitted on time, late and not at all, then each report", () => {
  const { subject, text } = digestEmail(email, people, { appUrl });
  expect(subject).toBe("Weekly reports: Demo <b>, week of 7 Dec 2026");
  expect(text).toContain("Submitted on time (1):\n  - Asha\n\nLate (1):\n  - Ben\n\nMissing (2):\n  - Chen\n  - Dee (reopened)");
  expect(text).toContain("What's next:\n  Nothing written");
  expect(text).toContain("GitHub summary, written by AI:\n  - Added <i>export</i>");
  expect(text).toContain(`Open Asha's report: ${appUrl}/reports/weekly/id-Asha`);
  expect(text).toContain(`Change your email settings: ${appUrl}/settings#notifications`);
});

it("leaves the GitHub summary and reopened reports out for employees", () => {
  const { text, html } = digestEmail({ ...email, to_admin: false }, people, { appUrl });
  for (const part of [text, html]) {
    expect(part).not.toContain("GitHub");
    expect(part).not.toContain("reopened");
    expect(part).toContain(`${appUrl}/my/project/reports/team/id-Asha`);
    expect(part).not.toContain("/reports/weekly/");
  }
});

it("escapes everything people wrote, and cannot be made to look like another part", () => {
  const { text, html } = digestEmail(email, people, { appUrl });
  expect(html).toContain("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;");
  expect(html).not.toMatch(/<(script|i|b)>/);
  expect(text).toContain("\n  == Missing ==");
  const submitted = submissionEmail(email, { appUrl });
  expect(submitted.subject).toBe("Asha Missing (0) submitted a weekly report for Demo <b>");
  expect(submitted.text).toContain("It was late.");
});

it("loads nothing from anywhere and links only to the app", () => {
  for (const { html } of [digestEmail(email, people, { appUrl }), reminderEmail(email, { appUrl }), submissionEmail(email, { appUrl })]) {
    expect(html).not.toMatch(/<img|<link|<style|src=|url\(/i);
    const links = [...html.matchAll(/href="([^"]*)"/g)].map(([, href]) => href);
    expect(links.length).toBeGreaterThan(1);
    for (const href of links) expect(href.startsWith(`${appUrl}/`)).toBe(true);
  }
});

it("uses the app's colours", () => {
  const css = readFileSync("app/globals.css", "utf8");
  const tokens: Record<string, string> = { muted: "text-muted", accent: "brand" };
  for (const [name, value] of Object.entries(emailColours)) {
    expect(css).toContain(`--${tokens[name] ?? name}: light-dark(${value},`);
  }
});

it("runs the job once a day, which is all that Vercel's Hobby plan allows", () => {
  const { crons } = JSON.parse(readFileSync("vercel.json", "utf8"));
  expect(crons).toEqual([{ path: "/api/cron/emails", schedule: expect.stringMatching(/^\d+ \d+ \* \* \*$/) }]);
});
