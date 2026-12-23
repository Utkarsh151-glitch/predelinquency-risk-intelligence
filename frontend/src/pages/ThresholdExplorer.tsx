import { useState } from "react";
import { Announcement } from "../components/Announcement";
import { Choice } from "../components/Choice";
import { ModelMarker } from "../components/ModelMarker";
import { SliderField } from "../components/SliderField";
import { decimal, integer, percent } from "../data/format";
import { MODEL_NAMES } from "../data/models";
import { MODEL_IDS, type ModelId } from "../data/schema";
import { useSite } from "../data/SiteData";
import { atCutoff, type Counting } from "../data/thresholds";

export function ThresholdExplorer() {
  const site = useSite();
  const [model, setModel] = useState<ModelId>("lightgbm");
  const [cutoff, setCutoff] = useState(0.5);
  const [counting, setCounting] = useState<Counting>("raw");
  const { probability, weight } = site.thresholds;
  const result = atCutoff(site, model, cutoff, counting);
  const precision = result.precision === null ? "not defined" : percent(result.precision);
  const flagged = percent(result.flaggedShare);
  const recall = percent(result.recall);

  return (
    <div className="explorer">
      <Choice
        legend="Model"
        value={model}
        onChange={setModel}
        options={MODEL_IDS.map((id) => ({ value: id, label: <><ModelMarker model={id} />{MODEL_NAMES[id]}</> }))}
      />
      <SliderField
        label="Flag customers with a probability of at least"
        value={cutoff}
        min={probability[0]!}
        max={probability.at(-1)!}
        step={0.01}
        digits={2}
        onChange={setCutoff}
      />
      <Choice
        legend="Count"
        value={counting}
        onChange={setCounting}
        options={[
          { value: "raw", label: "Customers" },
          { value: "weighted", label: `Weighted, each non-defaulter ${weight} times` },
        ]}
      />

      <dl className="facts">
        <div>
          <dt>Flagged, share of all {counting === "raw" ? "customers" : "weighted customers"}</dt>
          <dd className="num">{flagged}</dd>
        </div>
        <div>
          <dt>Precision, share of the flagged who defaulted</dt>
          <dd className="num">{precision}</dd>
        </div>
        <div>
          <dt>Recall, share of all defaulters who are flagged</dt>
          <dd className="num">{recall}</dd>
        </div>
      </dl>

      <table className="matrix">
        <caption>
          {MODEL_NAMES[model]} at a cut-off of {decimal(cutoff, 2)}, {counting === "raw" ? "in customers" : "in weighted counts"}
        </caption>
        <thead>
          <tr>
            <td />
            <th scope="col">Flagged</th>
            <th scope="col">Not flagged</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row">Defaulted</th>
            <td><span className="num">{integer(result.found)}</span> found</td>
            <td><span className="num">{integer(result.missed)}</span> missed</td>
          </tr>
          <tr>
            <th scope="row">Did not default</th>
            <td><span className="num">{integer(result.falseAlarms)}</span> false alarms</td>
            <td><span className="num">{integer(result.leftAlone)}</span> left alone</td>
          </tr>
        </tbody>
      </table>
      <Announcement
        text={`${MODEL_NAMES[model]}, cut-off ${decimal(cutoff, 2)}: ${flagged} flagged, precision ${precision}, recall ${recall}.`}
      />
    </div>
  );
}
