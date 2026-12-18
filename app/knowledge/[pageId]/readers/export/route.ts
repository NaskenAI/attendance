import { z } from "zod";
import { requireMember } from "@/lib/auth";
import { download } from "@/lib/download";
import { readersTable } from "@/lib/knowledge";
import { getKnowledgePage, getReaders } from "@/lib/knowledge-data";

/** The confirmation list as a download. The database answers only people who publish here. */
export async function GET(_request: Request, { params }: RouteContext<"/knowledge/[pageId]/readers/export">) {
  await requireMember();
  const id = z.uuid().safeParse((await params).pageId);
  const page = id.success ? await getKnowledgePage(id.data) : null;
  if (!page?.can_publish) return new Response("Not found", { status: 404 });
  return download(readersTable(await getReaders(page.id)), `${page.title} readers`, "csv");
}
