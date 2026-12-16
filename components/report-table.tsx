import Link from "next/link";
import type { Cell, Table } from "@/lib/report-tables";

type Props = {
  /** Read out by screen readers, and names the scrolling area. */
  caption: string;
  table: Table;
  /** Turns an id from the table into a link on the first column. */
  link?: (id: string) => string;
  /** Shows attendance as single marks, for the wide register. */
  compact?: boolean;
};

const marks: Record<string, { short: string; long: string; className: string }> = {
  Attended: { short: "✓", long: "✓ Attended", className: "font-bold text-good" },
  Missed: { short: "✕", long: "✕ Missed", className: "font-bold text-danger" },
  "Not recorded": { short: "!", long: "! Not recorded", className: "font-medium text-danger" },
  Low: { short: "▼", long: "▼ Low", className: "font-bold whitespace-nowrap text-danger" },
};

/** Dates, times and numbers stay on one line. Longer text wraps. */
const isShort = (cell: Cell) => typeof cell !== "string" || cell.length <= 24;

function CellContent({ cell, compact }: { cell: Cell; compact?: boolean }) {
  if (cell === null) return null;
  const mark = typeof cell === "string" && Object.hasOwn(marks, cell) ? marks[cell] : undefined;
  // Notes keep their line breaks. React escapes the text, so nothing in it can run.
  if (!mark) return typeof cell === "string" && !isShort(cell) ? <span className="whitespace-pre-line">{cell}</span> : cell;
  if (!compact) return <span className={mark.className}>{mark.long}</span>;
  return (
    <span className={mark.className}>
      <span aria-hidden="true">{mark.short}</span>
      <span className="sr-only">{cell}</span>
    </span>
  );
}

/** A report table. Wide ones scroll inside their own box, with the first column fixed. */
export function ReportTable({ caption, table, link, compact }: Props) {
  const firstCell = "sticky left-0 z-1 max-w-36 min-w-28 bg-surface px-3 py-2 text-left break-words sm:max-w-64";
  return (
    <div
      role="region"
      aria-label={caption}
      tabIndex={0}
      className="relative max-w-full overflow-x-auto rounded-lg border border-line bg-surface"
    >
      <table className="min-w-full border-collapse text-sm tabular-nums">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-line align-bottom">
            {table.columns.map((column, index) => (
              <th
                key={index}
                scope="col"
                className={`font-semibold ${index === 0 ? firstCell : "min-w-16 px-3 py-2 text-left"}`}
              >
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {table.rows.map((row, rowIndex) => {
            const id = table.ids?.[rowIndex];
            return (
              <tr key={rowIndex}>
                <th scope="row" className={`font-medium ${firstCell}`}>
                  {link && id ? (
                    <Link href={link(id)} prefetch={false} className="inline-block py-1 text-accent underline">
                      {row[0]}
                    </Link>
                  ) : (
                    row[0]
                  )}
                </th>
                {row.slice(1).map((cell, index) => (
                  <td key={index} className={`px-3 py-2 ${isShort(cell) ? "whitespace-nowrap" : "min-w-40"}`}>
                    <CellContent cell={cell} compact={compact} />
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
        {table.footer && (
          <tfoot className="border-t-2 border-line font-semibold">
            {table.footer.map((row, rowIndex) => (
              <tr key={rowIndex}>
                <th scope="row" className={firstCell}>
                  {row[0]}
                </th>
                {row.slice(1).map((cell, index) => (
                  <td key={index} className="px-3 py-2">
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tfoot>
        )}
      </table>
    </div>
  );
}
