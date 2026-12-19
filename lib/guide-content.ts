import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { guidePages } from "@/lib/guide";
import { slug as headingId } from "@/lib/markdown";

/** A guide page's Markdown, from docs/guide/ in the repository. It changes only through code. */
export async function readGuide(slug: string) {
  const page = guidePages.find((one) => one.slug === slug);
  if (!page) return null;
  return readFile(path.join(process.cwd(), "docs", "guide", page.file), "utf8");
}

/** When each guide file last changed: its last commit at build time, or else the build date. */
export function guideUpdated(slug: string): string | null {
  try {
    const dates = JSON.parse(process.env.GUIDE_DATES ?? "{}") as Record<string, string>;
    return dates[slug] ?? null;
  } catch {
    return null;
  }
}

/** One "## " section of a guide page, by its address such as "/knowledge/guide/managers#reviews": its heading and text. */
export async function readGuideSection(address: string) {
  const [path, anchor] = address.split("#");
  const source = await readGuide(path.split("/").at(-1) ?? "");
  if (!source || !anchor) return null;
  const sections = source.split(/^(?=## )/m);
  const section = sections.find((part) => part.startsWith("## ") && headingId(part.slice(3, part.indexOf("\n"))) === anchor);
  if (!section) return null;
  const end = section.indexOf("\n");
  return { title: section.slice(3, end).trim(), body: section.slice(end + 1).trim() };
}
