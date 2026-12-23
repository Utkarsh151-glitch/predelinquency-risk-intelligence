import type { IntervalRow } from "../charts/IntervalChart";
import { range } from "../data/format";
import { MODEL_NAMES } from "../data/models";
import { DataTable } from "./DataTable";

interface Props {
  caption: string;
  rows: IntervalRow[];
  format: (value: number) => string;
}

/** The numbers behind an IntervalChart. */
export function IntervalTable({ caption, rows, format }: Props) {
  return (
    <DataTable
      caption={caption}
      rows={rows}
      columns={[
        { header: "Model", cell: (row) => MODEL_NAMES[row.model] },
        { header: "Value", numeric: true, cell: (row) => format(row.estimate.value) },
        { header: "95% interval", numeric: true, cell: (row) => range(row.estimate.interval, format) },
      ]}
    />
  );
}
