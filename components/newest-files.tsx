import { FolderOpen } from "lucide-react";
import Link from "next/link";
import { ButtonLink } from "@/components/button-link";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { fileCells, fileColumns } from "@/components/file-rows";
import { getProjectFiles } from "@/lib/project-files";

const SHOWN = 5;

type Props = {
  projectId: string;
  timeZone: string;
  /** The page with every file. */
  path: string;
  canAdd: boolean;
  /** Nothing at all when there are no files, instead of saying so. */
  hideEmpty?: boolean;
};

/** A project's latest file links. Adding, editing and searching are on the page with all of them. */
export async function NewestFiles({ projectId, timeZone, path, canAdd, hideEmpty }: Props) {
  const files = await getProjectFiles(projectId);
  if (hideEmpty && files.length === 0) return null;
  const add = canAdd && <ButtonLink href={`${path}?add=link`}>Add a link</ButtonLink>;
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h2 className="text-base font-medium">Files</h2>
        {files.length > 0 && (
          <div className="flex flex-wrap items-center gap-4">
            <Link href={path} className="link inline-flex min-h-9 items-center pointer-coarse:min-h-11">
              All files
            </Link>
            {add}
          </div>
        )}
      </div>
      {files.length === 0 ? (
        <EmptyState icon={FolderOpen} text="No files have been added yet" action={add} />
      ) : (
        <DataTable
          caption="Newest files"
          // Only the five newest are here, so sorting them would mislead.
          columns={fileColumns.map(({ label }) => ({ label }))}
          rows={files.slice(0, SHOWN).map((file) => ({ key: file.id, cells: fileCells(file, timeZone) }))}
        />
      )}
    </section>
  );
}
