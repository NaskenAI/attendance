import { expect, test, type Page } from "@playwright/test";
import { addEmployeeRow, addProjectRow, giveAccess } from "../helpers/project-data";
import { createAuthUser, ensureSuperAdmin, uniqueEmail } from "../helpers/database";
import { signInAs } from "../helpers/browser-session";

test.use({ viewport: { width: 1440, height: 800 }, isMobile: false, hasTouch: false });

/** The whole left panel, bottom links and account menu included, fits without scrolling. */
async function expectSidebarFits(page: Page) {
  const panel = page.locator("div.sticky").filter({ has: page.getByRole("navigation", { name: "Main" }) }).locator("> div");
  await expect(panel.getByRole("button", { name: /Account menu/ })).toBeInViewport({ ratio: 1 });
  const { scroll, client } = await panel.evaluate((box) => ({ scroll: box.scrollHeight, client: box.clientHeight }));
  expect(scroll).toBeLessThanOrEqual(client);
}

test("the left panel fits a 1440 by 800 screen for the Owner and for a tech lead", async ({ page, context }) => {
  await signInAs(context, await ensureSuperAdmin());
  await page.goto("/");
  await expectSidebarFits(page);

  const project = await addProjectRow("Fits");
  const email = uniqueEmail("fits");
  await addEmployeeRow(project, "Fit Example", { email });
  const lead = await createAuthUser(email);
  await giveAccess(lead, project, "view");
  await signInAs(context, lead);
  await page.goto("/");
  await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Fits" })).toHaveAttribute("href", "/my/project");
  await expectSidebarFits(page);
});
