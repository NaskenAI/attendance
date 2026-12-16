import "server-only";
import writeXlsxFile, { type Row } from "write-excel-file/node";
import type { Cell, Table } from "@/lib/report-tables";

const allRows = (table: Table) => [table.columns, ...table.rows, ...(table.footer ?? [])];

function csvCell(cell: Cell) {
  if (cell === null) return "";
  if (typeof cell === "number") return String(cell);
  // A spreadsheet runs a cell starting with one of these as a formula.
  const safe = /^\s*[=+\-@\t\r\n]/.test(cell) ? `'${cell}` : cell;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

/** The leading mark tells Excel that the file is UTF-8. */
export function toCsv(table: Table) {
  return `﻿${allRows(table)
    .map((row) => row.map(csvCell).join(","))
    .join("\r\n")}\r\n`;
}

export function toXlsx(table: Table): Promise<Buffer> {
  const [header, ...rows] = allRows(table);
  const data: Row[] = [
    header.map((value) => ({ value: String(value), fontWeight: "bold", wrap: true })),
    // Text cells are stored as text, so Excel never reads them as formulas.
    ...rows.map((row) =>
      row.map((value) => {
        if (value === null) return null;
        return typeof value === "number" ? { value, type: Number } : { value, type: String, wrap: value.includes("\n") };
      }),
    ),
  ];
  return writeXlsxFile(data, {
    sheet: "Report",
    stickyRowsCount: 1,
    columns: header.map((_, index) => ({ width: index === 0 ? 28 : 14 })),
  }).toBuffer();
}
