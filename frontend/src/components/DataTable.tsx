import type { ReactNode } from "react";

export interface Column<Row> {
  header: string;
  cell: (row: Row) => ReactNode;
  /** Numbers line up on the right, in the monospaced font. */
  numeric?: boolean;
}

interface Props<Row> {
  caption: string;
  /** The first column names each row. */
  columns: Column<Row>[];
  rows: Row[];
  /** On phones, shows each row as a short block instead of scrolling sideways. */
  stacked?: boolean;
}

/** A wide table scrolls inside its own frame, which the keyboard can reach, so the page never scrolls sideways. */
export function DataTable<Row>({ caption, columns, rows, stacked }: Props<Row>) {
  return (
    <div className="table-frame" role="region" aria-label={caption} tabIndex={0}>
      <table className={stacked ? "stacked" : undefined}>
        <caption>{caption}</caption>
        <thead>
          <tr>
            {columns.map(({ header, numeric }) => (
              <th key={header} scope="col" className={numeric ? "right" : undefined}>
                {header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i}>
              {columns.map(({ header, cell, numeric }, j) =>
                j === 0 ? (
                  <th key={header} scope="row">
                    {cell(row)}
                  </th>
                ) : (
                  <td key={header} className={numeric ? "right num" : undefined} data-header={header}>
                    {cell(row)}
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
