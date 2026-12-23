import { useMemo } from "react";
import { drawReasons, type Reason } from "../charts/customer";
import { PlotChart } from "../charts/PlotChart";
import { signed } from "../data/format";
import { ChartFrame } from "./ChartFrame";
import { DataTable, type Column } from "./DataTable";

/** How far each feature group moved LightGBM's score. changed: also show the values from before a change. */
export function ReasonsChart({ reasons, changed = false }: { reasons: Reason[]; changed?: boolean }) {
  const draw = useMemo(() => drawReasons(reasons, changed), [reasons, changed]);
  const columns: Column<Reason>[] = [
    { header: "Group", cell: (row) => row.name },
    ...(changed ? [{ header: "Before", numeric: true, cell: (row: Reason) => signed(row.original, 3) }] : []),
    { header: changed ? "After" : "SHAP value", numeric: true, cell: (row) => signed(row.value, 3) },
  ];
  return (
    <ChartFrame
      title="Reasons explain the LightGBM score"
      subtitle={`SHAP values in log-odds: how far each feature group moved the score${changed ? ". Thin lines mark the original customer." : "."}`}
      source="the LightGBM model, before calibration."
      table={<DataTable caption="Reasons by feature group, in log-odds" rows={reasons} columns={columns} />}
    >
      <PlotChart height={280} draw={draw} label={`Reasons: ${reasons.map((row) => `${row.name} ${signed(row.value, 2)}`).join(", ")}.`} />
    </ChartFrame>
  );
}
