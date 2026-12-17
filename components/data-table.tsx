import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";

export type Column = {
  label: string;
  numeric?: boolean;
  /** Takes the full width of the block on a phone. */
  wide?: boolean;
};
export type Row = {
  key: string;
  /** One for each column. The first names the row. */
  cells: ReactNode[];
  /** The whole row opens the RowLink in it. */
  opens?: boolean;
};

type Props = { caption: string; columns: Column[]; rows: Row[] };

/**
 * A list as a table. On a phone each row becomes a block with its labels in
 * place. The roles are spelled out because changing how a table is displayed
 * makes some browsers stop treating it as one.
 */
export function DataTable({ caption, columns, rows }: Props) {
  return (
    <div className="overflow-hidden rounded-lg border border-line bg-surface">
      <table role="table" aria-label={caption} className="w-full text-left text-sm max-md:block">
        <thead role="rowgroup" className="max-md:sr-only">
          <tr role="row" className="border-b border-line">
            {columns.map(({ label, numeric }) => (
              <th
                key={label}
                role="columnheader"
                scope="col"
                className={`px-4 py-2 font-normal text-muted ${numeric ? "text-right" : ""}`}
              >
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody role="rowgroup" className="divide-y divide-line max-md:block">
          {rows.map(({ key, cells, opens }) => (
            <tr
              key={key}
              role="row"
              // Safari places the link's hit area by the row only when the row is transformed.
              className={`max-md:grid max-md:grid-cols-2 max-md:gap-x-4 max-md:gap-y-3 max-md:px-4 max-md:py-3 ${opens ? "relative translate-0 hover:bg-page" : ""}`}
            >
              {cells.map((cell, index) => {
                const { label, numeric, wide } = columns[index];
                const shared = "min-w-0 align-top break-words md:px-4 md:py-2.5";
                return index === 0 ? (
                  <th key={label} role="rowheader" scope="row" className={`font-normal max-md:col-span-2 ${shared}`}>
                    {cell}
                  </th>
                ) : (
                  <td key={label} role="cell" className={`${shared} ${numeric ? "tabular-nums md:text-right" : ""} ${wide ? "max-md:col-span-2" : ""}`}>
                    <span aria-hidden="true" className="block text-muted md:hidden">
                      {label}
                    </span>
                    {cell}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The link a whole row opens. Other controls in the row need `relative z-1` to stay on top. */
export function RowLink(props: Omit<ComponentProps<typeof Link>, "className" | "prefetch">) {
  return (
    <Link
      prefetch={false}
      className="font-medium text-accent underline outline-none after:absolute after:inset-0 focus-visible:after:outline-3 focus-visible:after:-outline-offset-3 focus-visible:after:outline-accent"
      {...props}
    />
  );
}
