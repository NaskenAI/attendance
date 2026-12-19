import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { canReadGuide, guidePages, howTo, ownGuide, type GuideViewer } from "@/lib/guide";
import { markdownHeadings } from "@/lib/markdown";
import { accountLabels, bottomLabels, menuFor, type MenuViewer } from "@/lib/menu";

const root = path.join(__dirname, "..", "..");
const guide = Object.fromEntries(guidePages.map(({ slug, file }) => [slug, readFileSync(path.join(root, "docs", "guide", file), "utf8")]));
const anchors = (slug: string) => new Set(markdownHeadings(guide[slug]).map(({ id }) => id));

/** Every page address in the app, from app/: route groups left out, [segments] matching anything. */
function routes(dir = path.join(root, "app"), prefix = ""): RegExp[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (!statSync(full).isDirectory()) return name === "page.tsx" || name === "route.ts" ? [new RegExp(`^${prefix || "/"}$`)] : [];
    const segment = /^\(.*\)$/.test(name) ? "" : /^\[.*\]$/.test(name) ? "/[^/]+" : `/${name.replace(/[.*+?^${}()|\\]/g, "\\$&")}`;
    return routes(full, prefix + segment);
  });
}
const appRoutes = routes();
const isRoute = (address: string) => appRoutes.some((route) => route.test(address));

/**
 * Pages added by the pull requests open alongside this one (#24 work items is #25, feedback #26). The guide already
 * describes them. Once one is merged its page exists, and the test below asks for it to be taken off this list.
 */
const pendingRoutes: string[] = [];

describe("the guide's links", () => {
  const links = Object.entries(guide).flatMap(([slug, text]) => [...text.matchAll(/\]\(([^)\s]+)\)/g)].map((match) => ({ slug, target: match[1] })));

  it("has links to check", () => {
    expect(links.length).toBeGreaterThan(20);
  });

  it("point to a real page of the app or a real heading in the guide", () => {
    for (const { slug, target } of links) {
      // A query, such as ?tab=to-dos, chooses a tab of the page; the page itself must exist.
      const [path, anchor] = target.split("#");
      const address = path.split("?")[0];
      if (!address) {
        expect(anchors(slug).has(anchor), `${slug}: #${anchor}`).toBe(true);
      } else if (address.startsWith("/knowledge/guide/")) {
        const other = address.slice("/knowledge/guide/".length);
        expect(other in guide, `${slug}: ${target}`).toBe(true);
        if (anchor) expect(anchors(other).has(anchor), `${slug}: ${target}`).toBe(true);
      } else {
        expect(address.startsWith("/") && !address.startsWith("//"), `${slug}: ${target} is not on this site`).toBe(true);
        expect(isRoute(address) || pendingRoutes.includes(address), `${slug}: ${target}`).toBe(true);
      }
    }
  });

  it("keeps the list of pages from other pull requests short-lived", () => {
    for (const address of pendingRoutes) expect(isRoute(address), `${address} exists now: remove it from pendingRoutes`).toBe(false);
  });

  it("from each main page goes to a real part of the guide", () => {
    for (const target of Object.values(howTo)) {
      const [address, anchor] = target.split("#");
      const slug = address.slice("/knowledge/guide/".length);
      expect(anchors(slug).has(anchor), target).toBe(true);
    }
  });
});

describe("who reads which guide page", () => {
  const employee: GuideViewer = { role: "employee", lead: false };
  const lead: GuideViewer = { role: "employee", lead: true };
  const manager: GuideViewer = { role: "admin", lead: false };
  const owner: GuideViewer = { role: "super_admin", lead: false };
  const readable = (viewer: GuideViewer) => guidePages.filter(({ slug }) => canReadGuide(slug, viewer)).map(({ slug }) => slug);

  it("is each person's own role and below", () => {
    expect(readable(employee)).toEqual(["getting-started", "employees"]);
    expect(readable(lead)).toEqual(["getting-started", "employees", "tech-leads"]);
    expect(readable(manager)).toEqual(["getting-started", "employees", "tech-leads", "managers"]);
    expect(readable(owner)).toEqual(["getting-started", "employees", "tech-leads", "managers", "owner"]);
    expect(canReadGuide("nothing", owner)).toBe(false);
    expect([employee, lead, manager, owner].map(ownGuide)).toEqual(["employees", "tech-leads", "managers", "owner"]);
  });

  it("starts each page with a title and a Where things are table, then numbered steps", () => {
    for (const { slug, title } of guidePages) {
      expect(guide[slug].startsWith(`# ${title}\n`), slug).toBe(true);
      expect(guide[slug], slug).toMatch(/## Where things are\n\n\|[^\n]+\|\n\|\s*-{3,}/);
      expect(guide[slug], slug).toMatch(/\n1\. /);
    }
  });

  it("uses no screenshots, outside links or email addresses", () => {
    for (const [slug, text] of Object.entries(guide)) {
      expect(text, slug).not.toMatch(/!\[|https?:\/\/|[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
    }
  });
});

describe("every sidebar item is in the guide", () => {
  const labelsFor = (viewer: MenuViewer) => [...menuFor(viewer).flat().map(({ label }) => label), ...bottomLabels(viewer.role), ...accountLabels];
  const employee = labelsFor({ role: "employee", waiting: 0, manages: false });
  const lead = labelsFor({ role: "employee", waiting: 0, manages: false, leads: "a-project" });
  const views = [{ id: "b", name: "Beta" }, { id: "c", name: "Gamma" }];
  const viewingLead = labelsFor({ role: "employee", waiting: 0, manages: false, leads: "a-project", views });
  const manager = labelsFor({ role: "admin", waiting: 0, manages: true });
  const owner = labelsFor({ role: "super_admin", waiting: 0, manages: true });
  const read = (...slugs: string[]) => slugs.map((slug) => guide[slug]).join("\n");

  it("finds the labels", () => {
    // Without the project's name, the project item says "My project": the guide's name for it.
    expect(employee).toEqual(["Home", "My project", "My to-dos", "My time", "Knowledge", "Send feedback", "Help", "Settings", "Sign out"]);
    // A tech lead's project pages are tabs of the same item: no separate one.
    expect(lead).toEqual(employee);
    expect(viewingLead).toEqual(employee);
  });

  it("names the employee's project item after the project, with the projects a tech lead may view under it", () => {
    const items = (viewer: MenuViewer) => menuFor(viewer).flat();
    const plain = items({ role: "employee", waiting: 0, manages: false, project: "thoughtlog" });
    expect(plain.map(({ label }) => label)).toEqual(["Home", "thoughtlog", "My to-dos", "My time", "Knowledge"]);
    expect(plain[1]).toMatchObject({ href: "/my/project" });
    expect(plain[1].sub).toBeUndefined();
    const viewing = items({ role: "employee", waiting: 0, manages: false, project: "thoughtlog", leads: "a-project", views });
    expect(viewing[1].also).toContain("/projects/a-project");
    expect(viewing[1].sub).toEqual([
      { href: "/projects/b", label: "Beta", note: "View only" },
      { href: "/projects/c", label: "Gamma", note: "View only" },
    ]);
    expect(manager).toEqual(["Home", "My work", "Calendar", "My time", "Projects", "People", "Reports", "Knowledge", "Send feedback", "Help", "Settings", "Sign out"]);
    expect(owner).toEqual([...manager.slice(0, 8), "Feedback", "Help", "Settings", "Sign out"]);
  });

  it("names each one in bold on the guide pages for the people who see it", () => {
    const check = (list: string[], text: string, who: string) => {
      for (const label of list) expect(text.includes(`**${label}**`), `${who} sidebar item "${label}" isn't in their guide`).toBe(true);
    };
    check(employee, read("getting-started", "employees"), "Employee");
    check(lead, read("getting-started", "employees", "tech-leads"), "Tech lead");
    check(viewingLead, read("getting-started", "employees", "tech-leads"), "Tech lead with other projects");
    check(manager, read("getting-started", "managers"), "Manager");
    check(owner, read("getting-started", "managers", "owner"), "Owner");
  });
});

describe("contributor notes", () => {
  it("ask for the guide to change with the app", () => {
    const notes = ["CLAUDE.md", "CONTRIBUTING.md"].filter((name) => existsSync(path.join(root, name))).map((name) => readFileSync(path.join(root, name), "utf8")).join("\n");
    expect(notes).toMatch(/docs\/guide\//);
  });
});
