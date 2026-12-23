import { useMemo } from "react";
import { drawReasons } from "../charts/customer";
import { PlotChart } from "../charts/PlotChart";
import { Announcement } from "../components/Announcement";
import { ChartFrame } from "../components/ChartFrame";
import { Choice } from "../components/Choice";
import { DataTable } from "../components/DataTable";
import { ModelMarker } from "../components/ModelMarker";
import { RiskBadge } from "../components/RiskBadge";
import { SliderField } from "../components/SliderField";
import { decimal, percent, signed } from "../data/format";
import { indexOfId, MONTHS, type IllustrativeDetail, type IllustrativeList } from "../data/illustrative";
import { MODEL_NAMES } from "../data/models";
import { MODEL_IDS, type ModelId } from "../data/schema";
import { useWhatIf, type Scored } from "../data/whatIf";

const DIGITS = 4; // the limits have four decimals

function Score({ score }: { score: Scored["scores"][ModelId] }) {
  return (
    <span className="score">
      <span className="num">{decimal(score.probability)}</span>
      <RiskBadge band={score.band} />
    </span>
  );
}

/** Not every customer has all 13 statements. */
export const allMonths = ({ statements }: IllustrativeList, { id }: IllustrativeDetail) => {
  const count = statements[indexOfId(id)]!;
  return count === MONTHS ? `all ${MONTHS} months` : `all ${count} ${count === 1 ? "statement" : "statements"}`;
};

export function WhatIf({ list, customer, original }: { list: IllustrativeList; customer: IllustrativeDetail; original: Scored }) {
  const panel = useWhatIf(customer.id, original);
  const { change, moved, updating, scored, failure } = panel;
  const reasons = useMemo(
    () => list.groups.map((name, i) => ({ name, value: scored.reasons[i]!, original: original.reasons[i]! })),
    [list, scored, original],
  );
  const changed = scored !== original;
  const draw = useMemo(() => drawReasons(reasons, changed), [reasons, changed]);

  return (
    <div className="what-if">
      <div className={updating ? "what-if-scores updating" : "what-if-scores"} aria-busy={updating}>
        <table>
          <caption>
            {updating ? "Updating the scores…" : moved ? "Scores for the changed statements" : "Scores for the original statements"}
          </caption>
          <thead>
            <tr>
              <th scope="col">Model</th>
              <th scope="col">Before</th>
              <th scope="col">After</th>
              <th scope="col" className="right">Percentile after</th>
            </tr>
          </thead>
          <tbody>
            {MODEL_IDS.map((model) => (
              <tr key={model}>
                <th scope="row"><span className="model-name"><ModelMarker model={model} />{MODEL_NAMES[model]}</span></th>
                <td><Score score={original.scores[model]} /></td>
                <td className="after"><Score score={scored.scores[model]} /></td>
                <td className="after right num">{decimal(scored.scores[model].percentile * 100, 1)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {failure && (
          <p className="failure" role="alert">
            {failure} The sliders and scores are back to the original customer.{" "}
            <button type="button" className="button" onClick={panel.retry}>Try the change again</button>
          </p>
        )}
      </div>

      <div className="what-if-sliders">
        <Choice
          legend="Apply to"
          value={change.scope}
          onChange={panel.setScope}
          options={[{ value: "latest", label: "latest statement" }, { value: "all", label: allMonths(list, customer) }]}
        />
        {list.sliders.map((name) => {
          const i = list.features.findIndex((feature) => feature.name === name);
          const { group, limits: [min, max] } = list.features[i]!;
          const before = customer.history[i]!.at(-1)!;
          const now = change.values[name];
          const remark = before === null ? (now === undefined ? "missing" : "was missing") : now === undefined ? undefined : `was ${before.toFixed(DIGITS)}`;
          return (
            <SliderField
              key={name} label={`${group} · ${name}`} value={now ?? before} min={min} max={max} step={0.01} digits={DIGITS}
              mark={before} remark={remark} onChange={(value) => panel.setValue(name, value, before)}
            />
          );
        })}
        <button type="button" className="button" disabled={!moved} onClick={panel.reset}>Reset all sliders</button>
      </div>

      <div className={updating ? "what-if-reasons updating" : "what-if-reasons"}>
        <ChartFrame
          title="Reasons explain the LightGBM score"
          subtitle={`SHAP values in log-odds: how far each feature group moved the score${changed ? ". Thin lines mark the original customer." : "."}`}
          source="the LightGBM model, before calibration."
          table={
            <DataTable
              caption="Reasons by feature group, in log-odds"
              rows={reasons}
              columns={[
                { header: "Group", cell: (row) => row.name },
                { header: "Before", numeric: true, cell: (row) => signed(row.original, 3) },
                { header: "After", numeric: true, cell: (row) => signed(row.value, 3) },
              ]}
            />
          }
        >
          <PlotChart height={280} draw={draw} label={`Reasons: ${reasons.map((row) => `${row.name} ${signed(row.value, 2)}`).join(", ")}.`} />
        </ChartFrame>
      </div>
      <Announcement
        text={updating || !moved ? "" : `New scores: ${MODEL_IDS.map((model) => `${MODEL_NAMES[model]} ${percent(scored.scores[model].probability)}, ${scored.scores[model].band}`).join("; ")}.`}
      />
    </div>
  );
}
