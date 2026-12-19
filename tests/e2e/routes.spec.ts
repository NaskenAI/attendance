// Every address of the app, for every role: what it opened before the redesign is in routes-before.json. A page a role
// could open must still open, or redirect to where it moved; a page a role couldn't open must stay out of reach.
// To record the baseline again (only on the commit before a navigation change): ROUTES_BASELINE=write.
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext, type Browser } from "@playwright/test";
import { signInAs } from "../helpers/browser-session";
import { seedShowcase, type Showcase } from "../helpers/showcase";

type Role = "signedOut" | "employee" | "lead" | "manager" | "owner";
const roles: Role[] = ["signedOut", "employee", "lead", "manager", "owner"];

/** Every page and download of the app, with made-up ids filled in. Webhooks, the cron job and sign-in callbacks are left out. */
const routes: Record<string, (s: Showcase) => string> = {
  "/": () => "/",
  "/access-ended": () => "/access-ended",
  "/calendar": () => "/calendar",
  "/catch-up": () => "/catch-up",
  "/email-settings": () => "/email-settings",
  "/employees": () => "/employees",
  "/employees/[employeeId]": (s) => `/employees/${s.people.employeeRecord}`,
  "/employees/[employeeId]/summary": (s) => `/employees/${s.people.employeeRecord}/summary`,
  "/employees/[employeeId]/summary/download": (s) => `/employees/${s.people.employeeRecord}/summary/download`,
  "/employees/import": (s) => `/employees/import?project=${s.project}`,
  "/employees/new": (s) => `/employees/new?project=${s.project}`,
  "/feedback": () => "/feedback",
  "/feedback/[feedbackId]": (s) => `/feedback/${s.feedback}`,
  "/feedback/inbox": () => "/feedback/inbox",
  "/feedback/inbox/export": () => "/feedback/inbox/export",
  "/feedback/new": () => "/feedback/new",
  "/knowledge": () => "/knowledge",
  "/knowledge/[pageId]": (s) => `/knowledge/${s.page}`,
  "/knowledge/[pageId]/edit": (s) => `/knowledge/${s.page}/edit`,
  "/knowledge/[pageId]/history": (s) => `/knowledge/${s.page}/history`,
  "/knowledge/[pageId]/readers": (s) => `/knowledge/${s.page}/readers`,
  "/knowledge/[pageId]/readers/export": (s) => `/knowledge/${s.page}/readers/export`,
  "/knowledge/drafts": () => "/knowledge/drafts",
  "/knowledge/drafts/[draftId]": (s) => `/knowledge/drafts/${s.draft}`,
  "/knowledge/guide/getting-started": () => "/knowledge/guide/getting-started",
  "/knowledge/guide/employees": () => "/knowledge/guide/employees",
  "/knowledge/guide/tech-leads": () => "/knowledge/guide/tech-leads",
  "/knowledge/guide/managers": () => "/knowledge/guide/managers",
  "/knowledge/guide/owner": () => "/knowledge/guide/owner",
  "/knowledge/new": () => "/knowledge/new",
  "/knowledge/review": () => "/knowledge/review",
  "/knowledge/sections": () => "/knowledge/sections",
  "/managers": () => "/managers",
  "/managers/access": () => "/managers/access",
  "/managers/audit": () => "/managers/audit",
  "/managers/requests": () => "/managers/requests",
  "/meetings/[meetingId]": (s) => `/meetings/${s.meeting}`,
  "/meetings/[meetingId]/attendance": (s) => `/meetings/${s.meeting}/attendance`,
  "/my/attendance": () => "/my/attendance",
  "/my/project/files": () => "/my/project/files",
  "/my/reports": () => "/my/reports",
  "/my/reports/[week]": (s) => `/my/reports/${s.week}`,
  "/my/reports/team": () => "/my/reports/team",
  "/my/reports/team/[reportId]": (s) => `/my/reports/team/${s.report}`,
  "/my/reviews": () => "/my/reviews",
  "/my/reviews/request": () => "/my/reviews/request",
  "/not-approved": () => "/not-approved",
  "/pending": () => "/pending",
  "/privacy": () => "/privacy",
  "/projects": () => "/projects?show=archived",
  "/projects/[projectId]": (s) => `/projects/${s.project}`,
  "/projects/[projectId]/email": (s) => `/projects/${s.project}/email`,
  "/projects/[projectId]/email/[conversationId]": (s) => `/projects/${s.project}/email/${s.conversation}`,
  "/projects/[projectId]/email/new": (s) => `/projects/${s.project}/email/new`,
  "/projects/[projectId]/files": (s) => `/projects/${s.project}/files`,
  "/projects/[projectId]/meetings": (s) => `/projects/${s.project}/meetings`,
  "/projects/[projectId]/people": (s) => `/projects/${s.project}/people`,
  "/projects/[projectId]/reports": (s) => `/projects/${s.project}/reports`,
  "/projects/[projectId]/reviews": (s) => `/projects/${s.project}/reviews`,
  "/projects/[projectId]/settings": (s) => `/projects/${s.project}/settings`,
  "/projects/[projectId]/weekly-reports": (s) => `/projects/${s.project}/weekly-reports`,
  "/projects/[projectId]/work": (s) => `/projects/${s.project}/work`,
  "/projects/[projectId]/work/export": (s) => `/projects/${s.project}/work/export`,
  "/projects/new": () => "/projects/new",
  "/reports": () => "/reports",
  "/reports/employees/[employeeId]": (s) => `/reports/employees/${s.people.employeeRecord}`,
  // One project each: across every project, the data earlier test files leave behind makes the Owner's export time out.
  "/reports/export": (s) => `/reports/export?report=employees&format=csv&project=${s.project}`,
  "/reports/export (meetings)": (s) => `/reports/export?report=meetings&format=csv&project=${s.project}`,
  "/reports/export (weekly)": (s) => `/reports/export?report=weekly&format=csv&project=${s.project}`,
  "/reports/export (monthly)": (s) => `/reports/export?report=monthly&format=csv&project=${s.project}`,
  "/reports/export (projects)": (s) => `/reports/export?report=projects&format=csv&project=${s.project}`,
  "/reports/export (register)": (s) => `/reports/export?report=register&format=csv&project=${s.project}`,
  "/reports/export (history)": (s) => `/reports/export?report=history&format=csv&employee=${s.people.employeeRecord}`,
  "/reports/export (weekly reports)": (s) => `/reports/export?report=weekly-reports&format=csv&project=${s.project}`,
  "/reports/export (time)": (s) => `/reports/export?report=time&format=csv&project=${s.project}`,
  "/reports/export (reviews)": (s) => `/reports/export?report=reviews&format=csv&project=${s.project}`,
  "/reports/export (xlsx)": (s) => `/reports/export?report=employees&format=xlsx&project=${s.project}`,
  // Time is private now: these send managers, tech leads and the Owner to Reports.
  "/reports/time": () => "/reports/time",
  "/reports/time/[personId]": (s) => `/reports/time/${s.people.employee}`,
  "/reports/weekly/[reportId]": (s) => `/reports/weekly/${s.report}`,
  "/sign-in": () => "/sign-in",
  "/time": () => "/time",
  "/time/entries": () => "/time/entries",
  "/time/export": () => "/time/export?what=entries",
  "/time/export (summary)": () => "/time/export?what=summary",
  "/time/settings": () => "/time/settings",
  "/time/shared": () => "/time/shared",
  "/timeline": () => "/timeline",
  "/to-dos": () => "/to-dos",
  "/to-dos/shared": () => "/to-dos/shared",
  "/work": () => "/work",
  "/work/[itemId]": (s) => `/work/${s.overdue}`,
  "/work/blockers/[blockerId]": (s) => `/work/blockers/${s.blocker}`,
};

/** Where a role lands when it isn't let in: the sign-in page, or a page that says why. */
const refusals = ["/sign-in", "/not-approved", "/access-ended", "/pending"];
const baselineFile = path.join(__dirname, "routes-before.json");

/** Taken away on purpose, with the reason. */
const removed: Record<string, string> = {
  "/reports/export (time)": "Time is private to each person, so nobody downloads anyone else's.",
};
type Outcome = { status: number; at: string };

async function open(browser: Browser, show: Showcase, role: Role) {
  const context = await browser.newContext();
  if (role !== "signedOut") await signInAs(context, show.people[role]);
  const results: Record<string, Outcome> = {};
  for (const [pattern, address] of Object.entries(routes)) results[pattern] = await follow(context.request, address(show));
  await context.close();
  return results;
}

/**
 * Opens an address the way a browser would. A page with a loading screen starts its answer before it knows the
 * outcome, so a redirect or a refusal then arrives inside a 200: Next adds a refresh tag for a redirect, and a bare
 * robots "noindex" tag for not found (the app's own tag says "noindex, nofollow").
 */
async function follow(request: APIRequestContext, address: string): Promise<Outcome> {
  let next = address;
  for (let hops = 0; hops < 10; hops += 1) {
    const response = await request.get(next, { maxRedirects: 20, failOnStatusCode: false });
    const at = new URL(response.url());
    if (response.status() !== 200 || !(response.headers()["content-type"] ?? "").includes("text/html")) return { status: response.status(), at: at.pathname };
    const html = await response.text();
    const moved = html.match(/<meta id="__next-page-redirect" http-equiv="refresh" content="\d+;url=([^"]+)"/i);
    if (moved) {
      next = new URL(moved[1].replace(/&amp;/g, "&"), at).toString();
      continue;
    }
    if (/<meta name="robots" content="noindex"\/?>/.test(html)) return { status: 404, at: at.pathname };
    return { status: 200, at: at.pathname };
  }
  throw new Error(`Too many redirects from ${address}`);
}

/** The same place whatever the made-up ids were: ids and dates become :id. */
const general = (at: string) => at.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|\d{4}-\d{2}-\d{2}/g, ":id");
type Before = { reached: boolean; at: string };

/** It opened at the address asked for, rather than being sent elsewhere or refused. */
const reached = (outcome: Outcome, asked: string) => outcome.status === 200 && outcome.at === asked.split("?")[0];

test("every old address still opens for whoever could open it, and for nobody else", async ({ browser }) => {
  test.setTimeout(600_000);
  const show = await seedShowcase();
  const now = Object.fromEntries(await Promise.all(roles.map(async (role) => [role, await open(browser, show, role)] as const))) as Record<Role, Record<string, Outcome>>;
  if (process.env.ROUTES_BASELINE === "write") {
    const baseline = Object.fromEntries(
      Object.entries(routes).map(([pattern, address]) => [
        pattern,
        Object.fromEntries(roles.map((role) => [role, { reached: reached(now[role][pattern], address(show)), at: general(now[role][pattern].at) }])),
      ]),
    );
    writeFileSync(baselineFile, `${JSON.stringify(baseline, null, 2)}\n`);
    return;
  }
  const before = JSON.parse(readFileSync(baselineFile, "utf8")) as Record<string, Record<Role, Before>>;
  const problems: string[] = [];
  for (const [pattern, address] of Object.entries(routes)) {
    for (const role of roles) {
      const outcome = now[role][pattern];
      const asked = address(show);
      const was = before[pattern][role];
      if (Object.hasOwn(removed, pattern)) {
        // Gone for everyone: not found, or a refusal or home for those who never had it.
        if (outcome.status !== 404 && !(outcome.status === 200 && (refusals.includes(outcome.at) || outcome.at === "/"))) {
          problems.push(`${role} still reaches ${pattern}, which was removed: ${outcome.status} at ${outcome.at}`);
        }
      } else if (was.reached) {
        // Still opens, here or where it moved, and isn't a refusal.
        if (outcome.status !== 200 || refusals.includes(outcome.at) && !refusals.includes(asked)) problems.push(`${role} lost ${pattern}: ${outcome.status} at ${outcome.at}`);
      } else if (reached(outcome, asked) || (outcome.status === 200 && !refusals.includes(outcome.at) && outcome.at !== "/" && general(outcome.at) !== was.at)) {
        // Refused before: may only end on a refusal, at home, or where it was sent before; never on the page or where it moved.
        problems.push(`${role} now reaches ${pattern}: ${outcome.status} at ${outcome.at}`);
      }
    }
  }
  expect(problems).toEqual([]);
});
