import { MODEL_NAMES } from "../data/models";
import { MODEL_IDS, type ModelId } from "../data/schema";
import { ModelMarker } from "./ModelMarker";

export function ModelLegend({ models = MODEL_IDS }: { models?: readonly ModelId[] }) {
  return (
    <ul className="legend" aria-label="Models">
      {models.map((model) => (
        <li key={model}>
          <ModelMarker model={model} />
          {MODEL_NAMES[model]}
        </li>
      ))}
    </ul>
  );
}
