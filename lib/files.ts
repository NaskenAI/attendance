import { z } from "zod";
import type { Database } from "@/lib/database.types";
import { tidy } from "@/lib/employee-import";

export type FileKind = Database["public"]["Enums"]["file_kind"];
export type ProjectFile = Database["public"]["Functions"]["project_file_list"]["Returns"][number];

export const fileKinds: Record<FileKind, string> = {
  spec: "Spec",
  design: "Design",
  meeting_notes: "Meeting notes",
  data: "Data",
  contract: "Contract",
  other: "Other",
};

/** The address if it is a plain https one, otherwise null. The database checks this again. */
export function safeUrl(text: string) {
  if (!URL.canParse(text)) return null;
  const url = new URL(text);
  // A user name before the domain can make an address look like another site.
  return url.protocol === "https:" && !url.username && !url.password && !text.includes("\\") ? url.href : null;
}

/** Where a link really goes. Look-alike letters show as xn--… */
export const domainOf = (url: string) => new URL(url).hostname.replace(/^www\./, "");

export const fileSchema = z.object({
  title: z.string().transform(tidy).pipe(z.string().min(1, "Enter a title").max(150, "Use 150 characters or fewer")),
  purpose: z.string().trim().min(1, "Say what it is for").max(500, "Use 500 characters or fewer"),
  kind: z.enum(Object.keys(fileKinds) as [FileKind, ...FileKind[]], "Choose a type"),
  url: z
    .string()
    .trim()
    .transform((text, context) => {
      const url = safeUrl(text);
      if (url && url.length <= 2000) return url;
      context.addIssue(url ? "Use a link of 2,000 characters or fewer" : "Enter a full link that starts with https://");
      return z.NEVER;
    }),
});

/** Files that match the search and type. The order, newest first, is kept. */
export function filterFiles(files: ProjectFile[], search: string, kind: string) {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  return files.filter((file) => {
    const text = `${file.title} ${file.purpose} ${file.url} ${file.added_by_name ?? ""}`.toLowerCase();
    return (!kind || file.kind === kind) && words.every((word) => text.includes(word));
  });
}
