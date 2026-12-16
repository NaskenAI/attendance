import { notFound } from "next/navigation";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { toCsv, toXlsx } from "@/lib/export";
import { parsePeriod } from "@/lib/periods";
import { getProject } from "@/lib/projects";
import { getEmployeeReport, getReport } from "@/lib/report-data";
import { describePeriod, reportTables, type ReportKind, type Table } from "@/lib/report-tables";

const isReport = (kind: string): kind is ReportKind => Object.hasOwn(reportTables, kind);

async function loadTable(params: Record<string, string>): Promise<{ table: Table; name: string }> {
  const kind = params.report ?? "";
  if (!isReport(kind)) notFound();
  const choice = parsePeriod(params);
  if (kind === "history") {
    const { report, employee } = await getEmployeeReport(params.employee, choice);
    return {
      table: reportTables.history(report),
      name: `${employee.full_name} meetings ${describePeriod(choice.period, report)}`,
    };
  }
  const project = params.project === undefined || params.project === "all" ? undefined : await getProject(params.project);
  const report = await getReport({ ...choice, projectId: project?.id, includeNotes: kind === "meetings" });
  return {
    table: reportTables[kind](report),
    name: `${project?.name ?? "All projects"} ${kind} ${describePeriod(choice.period, report)}`,
  };
}

export async function GET(request: NextRequest) {
  await requireAdmin();
  const params = Object.fromEntries(request.nextUrl.searchParams);
  const format = z.enum(["csv", "xlsx"]).safeParse(params.format);
  if (!format.success) notFound();

  const { table, name } = await loadTable(params);
  const fileName = `${name.replace(/[^\p{L}\p{M}\p{N}]+/gu, "-").replace(/^-|-$/g, "")}.${format.data}`;
  const body = format.data === "csv" ? toCsv(table) : new Uint8Array(await toXlsx(table));
  return new Response(body, {
    headers: {
      "Content-Type":
        format.data === "csv"
          ? "text/csv; charset=utf-8"
          : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="report.${format.data}"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
      "Cache-Control": "private, no-store",
    },
  });
}
