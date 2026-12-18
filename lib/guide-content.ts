import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { guidePages } from "@/lib/guide";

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
