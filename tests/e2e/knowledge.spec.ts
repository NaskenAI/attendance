import { expect, test } from "@playwright/test";
import { choose, expectNoSidewaysScroll, openFromMenu, openMenu, signInAs } from "../helpers/browser-session";
import { addEmployeeRow, addProjectRow, giveAccess } from "../helpers/project-data";
import { createAuthUser, createUserWithRole, uniqueEmail } from "../helpers/supabase";

test("a manager publishes required reading; an employee confirms it and suggests an edit", async ({ page, context }) => {
  const run = Math.random().toString(36).slice(2, 7);
  const project = await addProjectRow(`Handbook ${run}`);
  const email = uniqueEmail("knowledge");
  await addEmployeeRow(project, `Priya Example ${run}`, { email, start: "2026-01-01" });
  const priya = await createAuthUser(email);
  const manager = await createUserWithRole("admin");
  await giveAccess(manager, project);
  const section = `Rules ${run}`;
  const title = `Code review ${run}`;

  await signInAs(context, manager);
  await page.goto("/");
  await openFromMenu(page, "Knowledge");
  await expect(page.getByRole("heading", { name: "Knowledge", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "More" }).click();
  await page.getByRole("menuitem", { name: "Sections" }).click();
  await page.getByLabel("New section").fill(section);
  await page.getByRole("button", { name: "Add section" }).click();
  await expect(page.getByText("Section added")).toBeVisible();

  await page.goto("/knowledge/new");
  await choose(page, "Who it's for", `Handbook ${run}`);
  await choose(page, "Section", section);
  await page.getByLabel("Title").fill(title);
  // Anything that looks like HTML or a script link stays text.
  await page.getByLabel("Text", { exact: true }).fill("## Who reviews\n\nAsk **two** people.\n\n<script>alert(1)</script>\n\n[Don't](javascript:alert(1))");
  await page.getByRole("button", { name: "Preview" }).click();
  await expect(page.getByRole("heading", { name: "Who reviews" })).toBeVisible();
  await page.getByRole("button", { name: "Write" }).click();
  await page.getByRole("button", { name: "Publish page" }).click();
  await expect(page.getByRole("heading", { name: title })).toBeVisible();
  await expect(page.getByText("<script>alert(1)</script>")).toBeVisible();
  await expect(page.getByRole("link", { name: "Don't" })).toHaveCount(0);
  await page.getByRole("button", { name: "Required reading" }).click();
  await choose(page, "Required for", "Everyone on this project");
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Required reading for everyone on this project.")).toBeVisible();
  const address = page.url();

  await signInAs(context, priya);
  await page.goto("/my/project");
  // The project's Overview lists its Knowledge pages.
  await expect(page.getByRole("region", { name: "Knowledge" }).getByRole("link", { name: title })).toBeVisible();
  await openFromMenu(page, "Knowledge");
  const required = page.getByRole("region", { name: /Required reading/ });
  await required.getByRole("link", { name: title }).click();
  await page.getByRole("button", { name: "I have read this" }).click();
  await expect(page.getByText(/^You confirmed you read this on/)).toBeVisible();
  await expectNoSidewaysScroll(page);
  await page.getByRole("link", { name: "Suggest an edit" }).click();
  await page.getByLabel("Text", { exact: true }).fill("## Who reviews\n\nAsk **two** people, one of them the tech lead.");
  await page.getByLabel("Note for the reviewer (optional)").fill("Name the tech lead");
  await page.getByRole("button", { name: "Save suggestion" }).click();
  await page.getByRole("button", { name: "Send for review" }).click();
  await expect(page.getByText("Sent for review")).toBeVisible();
  const draft = page.url();
  // Not published yet.
  await page.goto(address);
  await expect(page.getByText("one of them the tech lead")).toHaveCount(0);

  await signInAs(context, manager);
  await page.goto("/knowledge/review");
  await page.getByRole("link", { name: title }).click();
  await expect(page.getByRole("region", { name: "Suggested changes" })).toContainText("Added");
  await page.getByRole("button", { name: "Publish" }).click();
  await choose(page, "What kind of change is this?", "Changed the rules: everyone confirms again");
  await page.getByRole("dialog").getByRole("button", { name: "Publish" }).click();
  await page.waitForURL(new RegExp(`${new URL(address).pathname}(\\?|$)`));
  await expect(page.getByText("one of them the tech lead")).toBeVisible();
  await page.getByRole("link", { name: "Who has read it" }).click();
  await expect(page.getByRole("table", { name: "Who has read it" })).toContainText("Not yet");
  await page.goto(`${address}/history`);
  await expect(page.getByRole("table", { name: "Versions" })).toContainText("from a suggestion");

  await signInAs(context, priya);
  await page.goto(draft);
  await expect(page.getByText("Published", { exact: true })).toBeVisible();
  await page.goto(address);
  await expect(page.getByRole("button", { name: "I have read this" })).toBeVisible();
});

test("the guide shows each person the pages for their role and below", async ({ page, context }) => {
  const run = Math.random().toString(36).slice(2, 7);
  const project = await addProjectRow(`Guide ${run}`);
  const email = uniqueEmail("guide");
  await addEmployeeRow(project, `Priya Example ${run}`, { email, start: "2026-01-01" });
  await signInAs(context, await createAuthUser(email));
  await page.goto("/");
  await openMenu(page);
  await page.getByRole("link", { name: "Help", exact: true }).click();
  await expect(page.getByRole("heading", { name: "For employees", level: 1 })).toBeVisible();
  await expect(page.getByText(/^Last updated /)).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Other guide pages" }).getByRole("link")).toHaveText(["Getting started"]);
  // The page streams behind a loading state, so the refusal shows as the not-found page, not a 404 status.
  for (const [slug, title] of [["managers", "For managers"], ["owner", "For the Owner"], ["tech-leads", "For tech leads"]]) {
    await page.goto(`/knowledge/guide/${slug}`);
    await expect(page.getByText("This page could not be found.")).toBeVisible();
    await expect(page.getByRole("heading", { name: title })).toHaveCount(0);
  }
  await page.goto("/my/attendance");
  // The "?" opens the page's part of the guide beside it, with a way to the whole page.
  await page.getByRole("button", { name: "Help for this page" }).click();
  const panel = page.getByRole("dialog", { name: "See your attendance" });
  await expect(panel).toBeVisible();
  await panel.getByRole("link", { name: "Open the whole guide" }).click();
  await expect(page).toHaveURL(/\/knowledge\/guide\/employees#see-your-attendance$/);
  await expect(page.getByRole("heading", { name: "See your attendance" })).toBeVisible();
});
