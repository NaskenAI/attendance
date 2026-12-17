import type { Column } from "@/components/data-table";
import { formatDateTime } from "@/lib/dates";
import { domainOf, fileKinds, safeUrl, type ProjectFile } from "@/lib/files";

/** The same columns for the newest files and the full list. */
export const fileColumns: Column[] = [
  { label: "File", sort: "asc" },
  { label: "Type", sort: "asc" },
  { label: "Added by", sort: "asc" },
  { label: "Added", sort: "desc" },
];

export function fileCells(file: ProjectFile, timeZone: string) {
  const url = safeUrl(file.url);
  return [
    <div key="file">
      {url ? (
        <>
          <a href={url} target="_blank" rel="noopener noreferrer" className="link font-medium">
            {file.title}
          </a>{" "}
          <span className="text-xs text-muted-foreground">({domainOf(url)})</span>
        </>
      ) : (
        <span className="font-medium">{file.title}</span>
      )}
      <span className="line-clamp-3 whitespace-pre-line text-xs text-muted-foreground">{file.purpose}</span>
    </div>,
    fileKinds[file.kind],
    file.added_by_name || "Someone who left",
    formatDateTime(file.created_at, timeZone),
  ];
}

export const fileValues = (file: ProjectFile) => [file.title, fileKinds[file.kind], file.added_by_name, file.created_at];
