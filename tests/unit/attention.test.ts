import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { titleWithCount, unreadFor } from "@/lib/attention-state";
import { markdownHeadings } from "@/lib/markdown";
import { attentionLearnMore, pageTips } from "@/lib/tips";

const root = path.join(__dirname, "..", "..");
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return name === "node_modules" || name.startsWith(".") ? [] : sources(full);
    return /\.(ts|tsx)$/.test(name) ? [full] : [];
  });
}
const code = ["app", "components", "lib"].flatMap((dir) => sources(path.join(root, dir))).map((file) => ({ file: path.relative(root, file), text: readFileSync(file, "utf8") }));

describe("one counts call per page load", () => {
  it("asks the database in one place only, shared for the whole request", () => {
    const callers = code.filter(({ text }) => /rpc\(\s*"my_attention"/.test(text)).map(({ file }) => file);
    expect(callers).toEqual(["lib/attention-data.ts"]);
    const data = readFileSync(path.join(root, "lib", "attention-data.ts"), "utf8");
    // cache() gives every caller in one request the same answer.
    expect(data).toMatch(/export const getAttention = cache\(async/);
  });

  it("feeds the sidebar, the bell, the tab title and the tips from that one answer", () => {
    const shell = readFileSync(path.join(root, "components", "member-shell.tsx"), "utf8");
    expect(shell).toMatch(/getAttention\(\)/);
    expect(shell).toMatch(/unread: attention\.counts/);
    expect(shell).toMatch(/<AttentionBell attention=\{attention\}/);
    const tip = readFileSync(path.join(root, "components", "page-tip.tsx"), "utf8");
    expect(tip).toMatch(/await getAttention\(\)/);
    // Nothing on the client asks for counts by itself.
    expect(code.filter(({ text }) => text.startsWith('"use client"') && /getAttention|my_attention/.test(text))).toEqual([]);
  });
});

describe("the tab title", () => {
  it("puts the total in front, once", () => {
    expect(titleWithCount("Attendance", 3)).toBe("(3) Attendance");
    expect(titleWithCount("(3) My work | Attendance", 5)).toBe("(5) My work | Attendance");
    expect(titleWithCount("(3) Attendance", 0)).toBe("Attendance");
  });

  it("matches sidebar counts to their items", () => {
    const counts = { reviews: 1, work: 2, feedback: 3, inbox: 4, knowledge: 5, reports: 6, email: 7 };
    expect(unreadFor("/work", counts, "employee")).toBe(2);
    expect(unreadFor("/knowledge", counts, "admin")).toBe(5);
    expect(unreadFor("/feedback/inbox", counts, "super_admin")).toBe(4);
    // Work, reviews, team reports and team email are all tabs of an employee's project.
    expect(unreadFor("/my/project", counts, "employee")).toBe(2 + 1 + 6 + 7);
    expect(unreadFor("/projects", counts, "admin")).toBe(7);
    // A project a tech lead only views has no Email tab.
    expect(unreadFor("/projects/some-project", counts, "employee")).toBe(0);
    expect(unreadFor("/", counts, "admin")).toBe(0);
    expect(unreadFor("/time", counts, "employee")).toBe(0);
  });
});

describe("tips", () => {
  const anchor = (link: string) => {
    const [address, id] = link.split("#");
    const slug = address.replace("/knowledge/guide/", "");
    const file = readFileSync(path.join(root, "docs", "guide", slug === "employees" ? "employees.md" : `${slug}.md`), "utf8");
    return markdownHeadings(file).some((heading) => heading.id === id);
  };

  it("are one sentence each, starting with what to do, with Learn more pointing at a real heading in the guide", () => {
    for (const [id, { text, learnMore }] of Object.entries(pageTips)) {
      expect(text.split(/(?<=[.?!])\s/).length, id).toBe(1);
      expect(text, id).toMatch(/^(Press|Read|Set|Connect|Open|Choose|Tick)\b/);
      expect(anchor(learnMore), `${id}: ${learnMore}`).toBe(true);
    }
    expect(anchor(attentionLearnMore)).toBe(true);
  });

  it("appear on the pages that need them, one each", () => {
    const uses = code.flatMap(({ file, text }) => [...text.matchAll(/<PageTip id="([^"]+)"/g)].map((match) => ({ file, id: match[1] })));
    expect(uses.map(({ id }) => id).toSorted()).toEqual(Object.keys(pageTips).toSorted());
    for (const { file } of uses) expect(uses.filter((use) => use.file === file), file).toHaveLength(1);
  });

  it("can't be hidden by Show tips when they're field help, tooltips or empty states", () => {
    // Only the first-visit tip reads the setting; the rest save it, show it in Settings, or describe its type.
    const setting = ["app/attention/actions.ts", "app/settings/forms.tsx", "app/settings/page.tsx", "lib/attention-state.ts", "lib/database.types.ts"];
    expect(code.filter(({ file, text }) => /show_tips/.test(text) && !setting.includes(file)).map(({ file }) => file)).toEqual(["components/page-tip.tsx"]);
  });
});
