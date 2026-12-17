import { FileList } from "@/components/file-list";
import { getProjectFiles } from "@/lib/project-files";

type Props = { projectId: string; timeZone: string; /** Open the form for a new link. */ adding?: boolean };

/** Every file link in a project, with search and the forms to change them. */
export async function ProjectFiles({ projectId, timeZone, adding }: Props) {
  return (
    <FileList projectId={projectId} files={await getProjectFiles(projectId)} timeZone={timeZone} adding={adding} />
  );
}
