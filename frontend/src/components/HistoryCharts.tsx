import { useMemo } from "react";
import { drawHistory, HISTORY_HEIGHT } from "../charts/customer";
import { PlotChart } from "../charts/PlotChart";
import { decimal } from "../data/format";
import type { HistoryGroup } from "../data/history";
import { ChartFrame } from "./ChartFrame";
import { DataTable } from "./DataTable";

function HistoryChart({ group, source }: { group: HistoryGroup; source: string }) {
  const draw = useMemo(() => drawHistory(group.lines), [group]);
  const names = group.lines.map((line) => line.name);
  const empty = group.lines.filter((line) => line.points.every((point) => point.value === null)).map((line) => line.name);
  return (
    <ChartFrame
      title={group.name}
      subtitle={empty.length === 0 ? "0 and 1 are the ends of the real range." : `Missing on every statement: ${empty.join(", ")}.`}
      source={source}
      table={
        <DataTable
          caption={`${group.name}: values on each statement, before scaling`}
          rows={group.lines[0]!.points.map((point, i) => ({ statement: point.statement, values: group.lines.map((line) => line.points[i]!.value) }))}
          columns={[
            { header: "Before the latest", cell: (row) => -row.statement },
            ...names.map((name, i) => ({
              header: name, numeric: true,
              cell: (row: { values: (number | null)[] }) => (row.values[i] === null ? "missing" : decimal(row.values[i]!, 4)),
            })),
          ]}
        />
      }
    >
      <PlotChart height={HISTORY_HEIGHT} draw={draw} label={`${names.join(", ")} over ${group.lines[0]!.points.length} statements.`} />
    </ChartFrame>
  );
}

/** One small chart per feature group, up to three features each. */
export function HistoryCharts({ groups, source }: { groups: HistoryGroup[]; source: string }) {
  return (
    <>
      <p>
        The three most important features of each group. Each one is scaled so that 0 is the 1st and 1 is the 99th percentile
        of the real training data.
      </p>
      <div className="chart-grid">
        {groups.map((group) => <HistoryChart key={group.name} group={group} source={source} />)}
      </div>
    </>
  );
}
