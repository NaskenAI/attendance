import { notFound } from "next/navigation";
import type { NextRequest } from "next/server";
import { isViewOnlyGuest } from "@/lib/access";
import { requireProjectViewer } from "@/lib/auth";
import { download } from "@/lib/download";
import { getProject } from "@/lib/projects";
import { parseWorkFilter, workTable } from "@/lib/work";
import { getWorkHistory } from "@/lib/work-data";

/** The history as it is filtered on the page. The database answers only with items the viewer may see. */
export async function GET(request: NextRequest, { params }: RouteContext<"/projects/[projectId]/work/export">) {
  await requireProjectViewer();
  const project = await getProject((await params).projectId);
  // Work is the project's own team's: not for a tech lead viewing it.
  if (await isViewOnlyGuest(project.id)) notFound();
  const filter = parseWorkFilter(Object.fromEntries(request.nextUrl.searchParams));
  const items = await getWorkHistory(project.id, filter);
  return download(workTable(items), `${project.name} work items`, "csv");
}
