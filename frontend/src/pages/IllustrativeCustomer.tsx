import { use, useMemo } from "react";
import { Link, useParams } from "react-router";
import { HistoryCharts } from "../components/HistoryCharts";
import { IllustrativeLabel } from "../components/IllustrativeLabel";
import { ScoreLine } from "../components/ScoreLine";
import { Section } from "../components/Section";
import { bandOf } from "../data/bands";
import { historyGroups } from "../data/history";
import { indexOfId, type IllustrativeDetail, type IllustrativeList } from "../data/illustrative";
import { illustrativeDetail, illustrativeList } from "../data/illustrativeFiles";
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

function Customer({ list, index }: { list: IllustrativeList; index: number }) {
  const customer = use(illustrativeDetail(index));
  const original = useMemo(() => scoresOf(list, index, customer), [list, index, customer]);
  const groups = useMemo(() => historyGroups(list, customer), [list, customer]);
  const statements = list.statements[index]!;
  return (
    <>
      <div className="page-head">
        <h1 className="num">{customer.id}</h1>
        <ScoreLine scores={original.scores} />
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
        <HistoryCharts groups={groups} source="generated statements." />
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
