import type { Band } from "../data/bands";
import { decimal } from "../data/format";
import { MODEL_NAMES } from "../data/models";
import { MODEL_IDS, type ModelId } from "../data/schema";
import { ModelMarker } from "./ModelMarker";
import { RiskBadge } from "./RiskBadge";

/** One customer's score and risk band from each model. */
export function ScoreLine({ scores }: { scores: Record<ModelId, { probability: number; band: Band }> }) {
  return (
    <ul className="legend">
      {MODEL_IDS.map((model) => (
        <li key={model}>
          <ModelMarker model={model} />
          {MODEL_NAMES[model]} <span className="num">{decimal(scores[model].probability)}</span>
          <RiskBadge band={scores[model].band} />
        </li>
      ))}
    </ul>
  );
}
