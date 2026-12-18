import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { canReadGuide, guidePages, howTo, ownGuide, type GuideViewer } from "@/lib/guide";
import { markdownHeadings } from "@/lib/markdown";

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
const pendingRoutes = ["/work", "/catch-up", "/feedback", "/feedback/new", "/feedback/inbox"];

describe("the guide's links", () => {
  const links = Object.entries(guide).flatMap(([slug, text]) => [...text.matchAll(/\]\(([^)\s]+)\)/g)].map((match) => ({ slug, target: match[1] })));

  it("has links to check", () => {
    expect(links.length).toBeGreaterThan(20);
  });

  it("point to a real page of the app or a real heading in the guide", () => {
    for (const { slug, target } of links) {
      const [address, anchor] = target.split("#");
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
  const source = readFileSync(path.join(root, "components", "sidebar.tsx"), "utf8");
  const between = (from: string, to: string) => {
    const start = source.indexOf(from);
    const end = source.indexOf(to, start + from.length);
    expect(start, from).toBeGreaterThan(-1);
    return source.slice(start, end === -1 ? undefined : end);
  };
  const labels = (text: string) => [...text.matchAll(/label: "([^"]+)"/g)].map((match) => match[1]).filter((label) => label !== "Tech lead");
  const menu = between("function menuFor", "\nconst roleNames");
  const everyone = [
    ...labels(between("const personal", "];")),
    // The links at the bottom of the menu, outside the lists.
    ...[...source.matchAll(/^\s+(Send feedback|How to use this app)\s*$/gm)].map((match) => match[1]),
  ];
  const employees = labels(between('if (role === "employee")', "if (!leads)"));
  const leads = labels(between('label: "Tech lead"', "];\n  }"));
  const managersAndOwner = menu.slice(menu.indexOf("if (!leads)"));
  const owner = labels(between('role === "super_admin"\n', ": manages"));
  const managers = labels(managersAndOwner).filter((label) => !owner.includes(label));
  const read = (...slugs: string[]) => slugs.map((slug) => guide[slug]).join("\n");

  it("finds the labels", () => {
    expect(everyone).toContain("My time");
    expect(everyone).toContain("How to use this app");
    expect(employees).toContain("My attendance");
    expect(leads).toContain("Project");
    expect(managers).toContain("Projects");
    expect(owner).toContain("Managers");
  });

  it("names each one in bold on the guide pages for the people who see it", () => {
    const check = (list: string[], text: string, who: string) => {
      for (const label of list) expect(text.includes(`**${label}**`), `${who} sidebar item "${label}" isn't in their guide`).toBe(true);
    };
    check([...everyone, ...employees], read("getting-started", "employees"), "Employee");
    check(leads, read("tech-leads"), "Tech lead");
    check([...everyone, ...managers], read("getting-started", "employees", "tech-leads", "managers"), "Manager");
    check(owner, read("owner"), "Owner");
  });
});

describe("contributor notes", () => {
  it("ask for the guide to change with the app", () => {
    const notes = ["CLAUDE.md", "CONTRIBUTING.md"].filter((name) => existsSync(path.join(root, name))).map((name) => readFileSync(path.join(root, name), "utf8")).join("\n");
    expect(notes).toMatch(/docs\/guide\//);
  });
});
