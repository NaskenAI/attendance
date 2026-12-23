import { expect, test, type Page } from "@playwright/test";
import { choose, expectNoSidewaysScroll, openMenu, signInAs } from "../helpers/browser-session";
import { addEmployeeRow, addProjectRow } from "../helpers/project-data";
import { createAuthUser, ensureSuperAdmin, uniqueEmail } from "../helpers/database";

// On a phone it is in the menu, below the main links.
const sendFeedback = async (page: Page, name: string | RegExp = /^Send feedback/) => {
  await page.getByRole("button", { name: "Open menu" }).click();
  return page.getByRole("dialog").getByRole("link", { name });
};

const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...new Array(64).fill(0)]);

test("an employee reports a bug, and sees the owner's reply and fix", async ({ page, context }) => {
  const run = Math.random().toString(36).slice(2, 7);
  const project = await addProjectRow(`Feedback ${run}`);
  const email = uniqueEmail("feedback");
  await addEmployeeRow(project, `Priya Example ${run}`, { email, start: "2026-01-01" });
  const priya = await createAuthUser(email);
  const owner = await ensureSuperAdmin();
  const title = `Save does nothing ${run}`;

  await signInAs(context, priya);
  await page.goto("/my/attendance");
  await (await sendFeedback(page)).click();
  await expect(page.getByRole("heading", { name: "Send feedback" })).toBeVisible();
  // What is sent with it is shown first: the page they came from, as a path.
  const sentWith = page.getByRole("region", { name: "Sent with your request" });
  await expect(sentWith).toContainText("/my/attendance");
  await expect(sentWith).not.toContainText("Not known Time zone");
  await choose(page, "Type", "Something is broken");
  await expect(page.getByText("What did you do, what did you expect, what happened instead?")).toBeVisible();
  await page.getByLabel("Title").fill(title);
  await page.getByLabel("Details").fill("I pressed Save and nothing happened.");
  await choose(page, "How much does it affect your work?", "Slows me down");
  // A file that isn't really an image is refused before anything is uploaded.
  await page.getByLabel("Screenshot (optional)").setInputFiles({ name: "notes.png", mimeType: "image/png", buffer: Buffer.from("<html>") });
  await expect(page.getByText("This file isn't a PNG or JPEG image")).toBeVisible();
  await page.getByLabel("Screenshot (optional)").setInputFiles({ name: "screen.png", mimeType: "image/png", buffer: png });
  await expectNoSidewaysScroll(page);
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByRole("status")).toContainText(/^Sent to \S+/);
  await page.getByRole("link", { name: "Open your request" }).click();
  await expect(page.getByRole("heading", { name: title })).toBeVisible();
  await expect(page.getByRole("link", { name: "Open screenshot" })).toBeVisible();
  const address = page.url();

  await signInAs(context, owner);
  await page.goto("/");
  // Below the main list, with the count of new requests.
  await openMenu(page);
  await expect(page.getByRole("dialog").getByRole("link", { name: /^Feedback ?\d+ new$/ })).toBeVisible();
  await page.getByRole("button", { name: "Close" }).click();
  await page.goto(`/feedback/inbox?q=${run}`);
  await page.getByRole("link", { name: title }).click();
  await page.getByRole("button", { name: "Copy for Claude Code" }).click();
  await page.getByText("Prompt for Claude Code").click();
  const prompt = page.locator("pre");
  await expect(prompt).toContainText("Fix this bug in the Attendance app");
  await expect(prompt).toContainText("Sent by: an employee");
  await expect(prompt).not.toContainText("Priya");
  await page.getByLabel("Reply").fill("Thanks, I can see it.");
  await page.getByRole("button", { name: "Send reply" }).click();
  await expect(page.getByText("Reply sent")).toBeVisible();
  await page.getByRole("button", { name: "Change status" }).click();
  const dialog = page.getByRole("dialog");
  await choose(page, "Status", "Done");
  await dialog.getByLabel("Pull request link (optional)").fill("https://github.com/example/app/pull/12");
  await dialog.getByRole("button", { name: "Save status" }).click();
  await expect(page.getByText("Status saved")).toBeVisible();

  await signInAs(context, priya);
  await page.goto("/my/attendance");
  await expect(await sendFeedback(page, "Send feedback New replies")).toBeVisible();
  await page.goto("/feedback");
  await expect(page.getByRole("table", { name: "My feedback" })).toContainText("Thanks, I can see it.");
  await page.goto(address);
  await expect(page.getByText("Fixed in https://github.com/example/app/pull/12 on")).toBeVisible();
  await page.goto("/my/attendance");
  await expect(await sendFeedback(page, "Send feedback")).toBeVisible();
  await page.keyboard.press("Escape");
  // Only the owner has the inbox.
  await page.goto("/feedback/inbox");
  await expect(page.getByRole("heading", { name: "Feedback", exact: true })).toBeHidden();
});
