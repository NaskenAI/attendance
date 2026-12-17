import Link from "next/link";
import { DataTable } from "@/components/data-table";
import { formatDateTime } from "@/lib/dates";
import { domainOf, fileKinds, safeUrl } from "@/lib/files";
import { getProjectFiles } from "@/lib/project-files";

const SHOWN = 5;

type Props = { projectId: string; timeZone: string; /** The page with every file. */ path: string };

/** A project's latest file links. Adding, editing and searching are on the page with all of them. */
export async function NewestFiles({ projectId, timeZone, path }: Props) {
  const files = await getProjectFiles(projectId);
  return (
    <section className="space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-5">
        <h2 className="text-lg font-semibold">Files</h2>
        <p className="flex gap-x-5">
          {files.length > 0 && (
            <Link href={path} className="inline-flex min-h-11 items-center text-accent underline">
              All files
            </Link>
          )}
          <Link href={`${path}?add=link`} className="inline-flex min-h-11 items-center text-accent underline">
            Add a link
          </Link>
        </p>
      </div>
      {files.length === 0 ? (
        <p className="text-muted">No files have been added yet.</p>
      ) : (
        <DataTable
          caption="Newest files"
          columns={[{ label: "File" }, { label: "Type" }, { label: "Added by" }, { label: "Added" }]}
          rows={files.slice(0, SHOWN).map((file) => {
            const url = safeUrl(file.url);
            return {
              key: file.id,
              cells: [
                <>
                  {url ? (
                    <>
                      <a href={url} target="_blank" rel="noopener noreferrer" className="font-medium text-accent underline">
                        {file.title}
                      </a>{" "}
                      <span className="text-muted">({domainOf(url)})</span>
                    </>
                  ) : (
                    <span className="font-medium">{file.title}</span>
                  )}
                  <span className="line-clamp-1 text-muted">{file.purpose}</span>
                </>,
                fileKinds[file.kind],
                file.added_by_name || "Someone who left",
                formatDateTime(file.created_at, timeZone),
              ],
            };
          })}
        />
      )}
    </section>
  );
}
