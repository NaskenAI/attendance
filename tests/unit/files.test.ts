import { expect, it } from "vitest";
import { domainOf, fileSchema, filterFiles, safeUrl, type ProjectFile } from "@/lib/files";

it("accepts only plain https links, and shows where they go", () => {
  for (const text of ["http://a.example", "javascript:alert(1)", "data:text/html,x", "a.example", "https://good.example@evil.example", "https://good.example\\@evil.example"]) {
    expect(safeUrl(text), text).toBeNull();
  }
  expect(domainOf(safeUrl("https://www.Docs.Example.com/d/1")!)).toBe("docs.example.com");
  expect(domainOf(safeUrl("https://gооgle.com/")!)).toMatch(/^xn--/); // Two Cyrillic letters.
  const parsed = fileSchema.safeParse({ title: " ", purpose: "", kind: "x", url: `https://a.example/${"x".repeat(2000)}` });
  expect(Object.keys(parsed.error!.flatten().fieldErrors)).toEqual(["title", "purpose", "kind", "url"]);
});

it("searches words in any order and filters by type", () => {
  const file = (title: string, kind: ProjectFile["kind"]) => ({ id: title, title, kind, purpose: "For the launch", url: "https://a.example", added_by_name: "Asha", created_at: "", can_edit: false });
  const files = [file("Launch spec", "spec"), file("Colours", "design")];
  expect(filterFiles(files, "spec LAUNCH", "").map(({ title }) => title)).toEqual(["Launch spec"]);
  expect(filterFiles(files, "asha", "design").map(({ title }) => title)).toEqual(["Colours"]);
  expect(filterFiles(files, "", "")).toEqual(files);
});
