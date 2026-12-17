import "server-only";
import { toCsv, toXlsx } from "@/lib/export";
import type { Table } from "@/lib/report-tables";

/** A table as a file to save, named after what is in it. */
export async function download(table: Table, name: string, format: "csv" | "xlsx") {
  const fileName = `${name.replace(/[^\p{L}\p{M}\p{N}]+/gu, "-").replace(/^-|-$/g, "")}.${format}`;
  return new Response(format === "csv" ? toCsv(table) : new Uint8Array(await toXlsx(table)), {
    headers: {
      "Content-Type":
        format === "csv" ? "text/csv; charset=utf-8" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="report.${format}"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
      "Cache-Control": "private, no-store",
    },
  });
}
