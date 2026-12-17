import { FileList } from "@/components/file-list";
import { getProjectFiles } from "@/lib/project-files";

type Props = { projectId: string; timeZone: string; canAdd: boolean };

/** Every file link in a project, with search and the forms to change them. */
export async function ProjectFiles({ projectId, timeZone, canAdd }: Props) {
  return <FileList projectId={projectId} files={await getProjectFiles(projectId)} timeZone={timeZone} canAdd={canAdd} />;
}
