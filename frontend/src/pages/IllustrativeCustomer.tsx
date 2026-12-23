import { use, useMemo } from "react";
import { Link, useParams } from "react-router";
import { drawHistory, HISTORY_HEIGHT } from "../charts/customer";
import { PlotChart } from "../charts/PlotChart";
import { ChartFrame } from "../components/ChartFrame";
import { DataTable } from "../components/DataTable";
import { IllustrativeLabel } from "../components/IllustrativeLabel";
import { ModelMarker } from "../components/ModelMarker";
import { RiskBadge } from "../components/RiskBadge";
import { Section } from "../components/Section";
import { bandOf } from "../data/bands";
import { decimal } from "../data/format";
import { historyGroups, type HistoryGroup } from "../data/history";
import { indexOfId, type IllustrativeDetail, type IllustrativeList } from "../data/illustrative";
import { illustrativeDetail, illustrativeList } from "../data/illustrativeFiles";
import { MODEL_NAMES } from "../data/models";
import { MODEL_IDS } from "../data/schema";
import type { Scored } from "../data/whatIf";
import { WhatIf } from "./WhatIf";

function scoresOf(list: IllustrativeList, index: number, customer: IllustrativeDetail): Scored {
  const scores = MODEL_IDS.map((model, i) => {
    const probability = list.scores[model][index]!;
    return [model, { probability, band: bandOf(probability, list.cutoffs), percentile: customer.percentiles[i]! }];
  });
  return { scores: Object.fromEntries(scores) as Scored["scores"], reasons: customer.reasons };
}

function HistoryChart({ group }: { group: HistoryGroup }) {
  const draw = useMemo(() => drawHistory(group.lines), [group]);
  const names = group.lines.map((line) => line.name);
  const empty = group.lines.filter((line) => line.points.every((point) => point.value === null)).map((line) => line.name);
  return (
    <ChartFrame
      title={group.name}
      subtitle={empty.length === 0 ? "0 and 1 are the ends of the real range." : `Missing on every statement: ${empty.join(", ")}.`}
      source="generated statements."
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

function Customer({ list, index }: { list: IllustrativeList; index: number }) {
  const customer = use(illustrativeDetail(index));
  const original = useMemo(() => scoresOf(list, index, customer), [list, index, customer]);
  const groups = useMemo(() => historyGroups(list, customer), [list, customer]);
  const statements = list.statements[index]!;
  return (
    <>
      <div className="page-head">
        <h1 className="num">{customer.id}</h1>
        <ul className="legend">
          {MODEL_IDS.map((model) => (
            <li key={model}>
              <ModelMarker model={model} />
              {MODEL_NAMES[model]} <span className="num">{decimal(original.scores[model].probability)}</span>
              <RiskBadge band={original.scores[model].band} />
            </li>
          ))}
        </ul>
        <p className="note">
          Scores are probabilities of default, relative to this subsampled dataset. This customer has{" "}
          {statements === 1 ? "1 statement" : `${statements} statements`}.
        </p>
      </div>

      <Section heading="What would the models say if the statements were different?">
        <WhatIf key={customer.id} list={list} customer={customer} original={original} />
        <div className="notes">
          <p className="note">Feature names are anonymized by American Express; only the group is known.</p>
          <p className="note">
            Sliders stay inside the range seen in real data, because the models’ scores are only meaningful there. The line on
            each slider marks the original value.
          </p>
          <p className="note">
            Applying a change to every statement moves them all by the same amount, so the shape of the history is kept. The percentile is
            the share of real validation customers with a lower score. It moves smoothly, while a probability can stay the
            same after a small change and then jump, because calibration works in steps.
          </p>
        </div>
      </Section>

      <Section heading="The original statement history">
        <p>
          The three most important features of each group. Each one is scaled so that 0 is the 1st and 1 is the 99th
          percentile of the real training data.
        </p>
        <div className="chart-grid">
          {groups.map((group) => <HistoryChart key={group.name} group={group} />)}
        </div>
      </Section>
    </>
  );
}

export default function IllustrativeCustomer() {
  const { id = "" } = useParams();
  const list = use(illustrativeList());
  const index = indexOfId(id);
  const exists = index >= 0 && index < list.statements.length;
  return (
    <>
      <IllustrativeLabel />
      {exists ? (
        <Customer list={list} index={index} />
      ) : (
        <div className="message">
          <h1>There is no illustrative customer with this ID</h1>
          <p>IDs run from ILL-0001 to ILL-{String(list.statements.length).padStart(4, "0")}.</p>
        </div>
      )}
      <p className="next-page">
        <Link to="/illustrative">All illustrative customers</Link>
      </p>
    </>
  );
}
