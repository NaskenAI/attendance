import { cn } from "cn";
import Link from "next/link";
import type { ReactNode } from "react";
import { DataTable, RowLink, type Column } from "@/components/data-table";
import { MarkShape } from "@/components/register-mark";
import { Status } from "@/components/status";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, tablePanelClass, TableRow } from "@/components/ui/table";
import { withoutRepeats, type Cell, type Table as ReportRows } from "@/lib/report-tables";

type Props = {
  /** Read out by screen readers. */
  caption: string;
  table: ReportRows;
  /** Where rows lead: an id from the table goes on the end. */
  link?: string;
  /** An employee's own view: plain grey words, no warnings. */
  quiet?: boolean;
};

/** Columns that are in date order when sorted by `when`. */
const dated = ["Meeting", "Date", "Week", "Month"];
const named = ["Employee", "Employee ID", "Project"];

function show(cell: Cell, quiet = false): ReactNode {
  switch (cell) {
    case "Attended":
      return <Status tone={quiet ? "neutral" : "good"}>Attended</Status>;
    case "Missed":
      return <Status tone={quiet ? "neutral" : "danger"}>Missed</Status>;
    case "Not recorded":
      return <Status tone={quiet ? "neutral" : "danger"}>Not recorded</Status>;
    case "Low":
      return quiet ? "Low" : <span className="text-destructive">Low</span>;
    default:
      // React escapes the text, so nothing in a note can run.
      return cell;
  }
}

/** A report on the page. Its rows are the same ones that the downloads have. */
export function ReportTable({ caption, table: full, link, quiet }: Props) {
  const table = withoutRepeats(full);
  const isDated = (label: string) => dated.some((start) => label.startsWith(start));
  const isNumeric = (index: number) =>
    table.rows.some((row) => typeof row[index] === "number") &&
    table.rows.every((row) => row[index] === null || typeof row[index] === "number");
  const columns = table.columns.map((label, index): Column => {
    const numeric = isNumeric(index);
    if (label === "Attendance %") return { label, numeric, sort: "asc", phone: true };
    if (numeric) return { label, numeric, sort: "desc" };
    if (isDated(label) && table.when) return { label, sort: "desc" };
    return { label, sort: named.includes(label) ? "asc" : undefined };
  });
  return (
    <DataTable
      caption={caption}
      columns={columns}
      footer={table.footer?.map((row) => row.map((cell) => show(cell, quiet)))}
      rows={table.rows.map((row, rowIndex) => {
        const id = table.ids?.[rowIndex];
        const opens = Boolean(link && id);
        return {
          key: String(rowIndex),
          opens,
          values: row.map((cell, index) => (table.when && isDated(table.columns[index]) ? table.when[rowIndex] : cell)),
          cells: row.map((cell, index) =>
            index === 0 && opens ? (
              <RowLink key="link" href={`${link}/${id}`}>
                {cell}
              </RowLink>
            ) : (
              show(cell, quiet)
            ),
          ),
        };
      })}
    />
  );
}

/** People by every meeting in a period. It scrolls inside its own box, with the names fixed. */
export function RegisterReport({ caption, table, link }: Required<Omit<Props, "quiet">>) {
  const firstCell = "sticky left-0 z-1 max-w-36 min-w-28 break-words sm:max-w-64";
  return (
    <div role="region" aria-label={caption} tabIndex={0} className={cn(tablePanelClass, "relative max-w-full overflow-x-auto")}>
      <Table className="w-auto min-w-full">
        <caption className="sr-only">{caption}</caption>
        <TableHeader>
          <TableRow className="align-bottom">
            {table.columns.map((column, index) => (
              <TableHead key={index} className={index === 0 ? cn(firstCell, "bg-muted") : "min-w-24"}>
                {column}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody className="divide-y divide-row-line">
          {table.rows.map((row, rowIndex) => (
            <TableRow key={rowIndex}>
              <th scope="row" className={cn(firstCell, "bg-card px-4 py-3 font-normal")}>
                <Link href={`${link}/${table.ids?.[rowIndex]}`} prefetch={false} className="font-medium hover:underline">
                  {row[0]}
                </Link>
              </th>
              {row.slice(1).map((cell, index) => (
                <TableCell key={index}>
                  {cell === "Attended" || cell === "Missed" ? (
                    <MarkShape mark={cell === "Attended" ? "attended" : "missed"} text={cell} />
                  ) : (
                    cell
                  )}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
        <TableFooter>
          {table.footer?.map((row, rowIndex) => (
            <TableRow key={rowIndex}>
              <th scope="row" className={cn(firstCell, "border-t bg-muted px-4 py-3 font-medium")}>
                {row[0]}
              </th>
              {row.slice(1).map((cell, index) => (
                <TableCell key={index} className="border-t">
                  {cell}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableFooter>
      </Table>
    </div>
  );
}
