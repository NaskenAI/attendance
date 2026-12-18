import { notFound } from "next/navigation";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { toCsv } from "@/lib/export";
import { summaryTables, type LeaverSummary } from "@/lib/leaver-summary";
import { createClient } from "@/lib/supabase/server";
import { makeZip } from "@/lib/zip";

/** One CSV file for each part of the summary, in a folder named after the person. */
export async function GET(_request: Request, { params }: RouteContext<"/employees/[employeeId]/summary/download">) {
  await requireAdmin();
  const id = z.uuid().safeParse((await params).employeeId);
  if (!id.success) notFound();
  const { data, error } = await (await createClient()).rpc("leaver_summary", { p_employee_id: id.data });
  if (error) throw new Error("Could not load the summary", { cause: error });
  if (!data) notFound();
  const { data: work } = await (await createClient()).rpc("leaver_work", { p_employee_id: id.data });
  const summary = { ...(data as unknown as LeaverSummary), work: (work ?? undefined) as LeaverSummary["work"] };
  const folder = summary.person.name.replace(/[^\p{L}\p{M}\p{N}]+/gu, "-").replace(/^-|-$/g, "") || "leaver";
  const encoder = new TextEncoder();
  const zip = makeZip(summaryTables(summary).map(({ name, table }) => ({ name: `${folder}/${name}.csv`, data: encoder.encode(toCsv(table)) })));
  return new Response(zip, {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="leaver-summary.zip"; filename*=UTF-8''${encodeURIComponent(`leaver-summary-${folder}.zip`)}`,
      "Cache-Control": "private, no-store",
    },
  });
}
