"use client";

import { cn } from "cn";
import { ArrowDown, ArrowUp } from "lucide-react";
import Link from "next/link";
import { useId, useState, type ComponentProps, type ReactNode } from "react";
import { SelectField } from "@/components/field";
import { HelpTip } from "@/components/help-tip";
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  tablePanelClass,
  TableRow,
} from "@/components/ui/table";
import { compareCells, type SortDirection, type SortValue } from "@/lib/table-sort";

export type Column = {
  label: string;
  /** Needed only when two columns can have the same label. */
  key?: string;
  numeric?: boolean;
  /** Takes the full width of the block on a phone. */
  wide?: boolean;
  /** Can be sorted, this way first. Each row then needs `values`. */
  sort?: SortDirection;
  /** The heading is for screen readers only, as for a column of buttons. */
  hideLabel?: boolean;
  /** A one-line explanation behind an ⓘ, for headings whose meaning isn't obvious. */
  help?: string;
  /** One of the columns a phone shows. When no column is marked, a phone shows the first two; buttons always show. */
  phone?: boolean;
};
export type Row = {
  key: string;
  /** One for each column. The first names the row. */
  cells: ReactNode[];
  /** What to sort each column by. */
  values?: SortValue[];
  /** The whole row opens the RowLink in it. */
  opens?: boolean;
};

type Props = {
  caption: string;
  columns: Column[];
  rows: Row[];
  /** The column the rows already follow, in its own first direction. */
  sorted?: number;
  /** Totals, with one cell for each column. */
  footer?: ReactNode[][];
  /** Has as many columns as there are projects or weeks, so it scrolls sideways in its own box. */
  wide?: boolean;
};

/**
 * A list as a table. On a phone each row becomes a block with its two most
 * important columns, its first two unless others are marked, and its buttons. The roles are spelled out because changing how a table is displayed
 * makes some browsers stop treating it as one.
 */
export function DataTable({ caption, columns, rows, sorted, footer = [], wide }: Props) {
  const id = useId();
  const [chosen, setChosen] = useState<{ column: number; direction: SortDirection } | null>(null);
  const current =
    chosen ?? (sorted === undefined ? null : { column: sorted, direction: columns[sorted].sort ?? ("asc" as const) });
  const shown = chosen
    ? rows.toSorted((a, b) =>
        compareCells(a.values?.[chosen.column] ?? null, b.values?.[chosen.column] ?? null, chosen.direction),
      )
    : rows;
  const sortBy = (column: number) => {
    const first = columns[column].sort ?? "asc";
    const again = current?.column === column && current.direction === first;
    setChosen({ column, direction: again ? (first === "asc" ? "desc" : "asc") : first });
  };
  const sortable = columns.flatMap(({ label, sort }, index) => (sort ? [{ value: String(index), label }] : []));

  return (
    <div className="space-y-3">
      {sortable.length > 1 && rows.length > 1 && (
        // The headings, which sort on a wide screen, are not shown on a phone.
        <div className="max-w-60 md:hidden">
          <SelectField
            id={id}
            label="Sort by"
            placeholder="As listed"
            options={sortable}
            value={current ? String(current.column) : ""}
            onValueChange={(value) => setChosen({ column: Number(value), direction: columns[Number(value)].sort! })}
          />
        </div>
      )}
      {/* "relative" keeps the hidden words in the table inside its box. Without it they widen the whole page. */}
      <div className={cn(tablePanelClass, wide && "relative overflow-x-auto")}>
        <Table role="table" aria-label={caption} className="max-md:block">
          <TableHeader role="rowgroup" className="max-md:sr-only">
            <TableRow role="row">
              {columns.map(({ key, label, numeric, sort, hideLabel, help }, index) => {
                const isCurrent = current?.column === index;
                const Arrow = current?.direction === "desc" ? ArrowDown : ArrowUp;
                return (
                  <TableHead
                    key={key ?? label}
                    role="columnheader"
                    aria-sort={isCurrent ? (current.direction === "asc" ? "ascending" : "descending") : undefined}
                    className={cn(numeric && "text-right")}
                  >
                    {sort ? (
                      <button
                        type="button"
                        onClick={() => sortBy(index)}
                        className="inline-flex cursor-pointer items-center gap-1 hover:text-foreground pointer-coarse:min-h-11"
                      >
                        {label}
                        {isCurrent && <Arrow aria-hidden="true" className="size-3" />}
                      </button>
                    ) : (
                      <span className={cn(hideLabel && "sr-only")}>{label}</span>
                    )}
                    {help && <HelpTip label={label} text={help} />}
                  </TableHead>
                );
              })}
            </TableRow>
          </TableHeader>
          <TableBody role="rowgroup" className="divide-y divide-row-line max-md:block">
            {shown.map((row) => (
              <BodyRow key={row.key} row={row} columns={columns} />
            ))}
          </TableBody>
          {footer.length > 0 && (
            <TableFooter role="rowgroup" className="divide-y divide-row-line border-t max-md:block">
              {footer.map((cells, index) => (
                <BodyRow key={index} row={{ key: String(index), cells }} columns={columns} />
              ))}
            </TableFooter>
          )}
        </Table>
      </div>
    </div>
  );
}

function BodyRow({ row: { cells, opens }, columns }: { row: Row; columns: Column[] }) {
  const marked = columns.some(({ phone }) => phone);
  return (
    <TableRow
      role="row"
      className={cn(
        "max-md:grid max-md:grid-cols-2 max-md:grid-flow-dense max-md:gap-x-4 max-md:gap-y-1 max-md:py-2",
        // Safari places the link's hit area by the row only when the row is transformed.
        opens && "relative translate-0 hover:bg-muted",
      )}
    >
      {cells.map((cell, index) => {
        const { key, label, numeric, wide, hideLabel, help, phone } = columns[index];
        const shared = "min-w-0 break-words max-md:p-0";
        if (index === 0) {
          return (
            <th key={key ?? label} role="rowheader" scope="row" className={cn("px-3 py-2 font-normal max-md:col-span-2", shared)}>
              {cell}
            </th>
          );
        }
        const isEmpty = cell === null || cell === undefined || cell === "";
        return (
          <TableCell
            key={key ?? label}
            role="cell"
            className={cn(shared, numeric && "md:text-right md:whitespace-nowrap", wide && "max-md:col-span-2", (isEmpty || !((index === 1 && !marked) || phone || hideLabel)) && "max-md:hidden")}
          >
            {!hideLabel && (
              <span className="block text-xs font-normal text-muted-foreground md:hidden">
                <span aria-hidden="true">{label}</span>
                {help && <HelpTip label={label} text={help} />}
              </span>
            )}
            {cell}
          </TableCell>
        );
      })}
    </TableRow>
  );
}

/** The link a whole row opens. Other controls in the row need `relative z-1` to stay on top. */
export function RowLink(props: Omit<ComponentProps<typeof Link>, "className" | "prefetch">) {
  return (
    <Link
      prefetch={false}
      className="font-medium outline-none after:absolute after:inset-0 hover:underline focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ring"
      {...props}
    />
  );
}
