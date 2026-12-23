import { useId } from "react";
import { BANDS } from "../data/bands";
import { SORTS, type Filters, type Sort } from "../data/explorer";
import { MODEL_NAMES } from "../data/models";
import { MODEL_IDS } from "../data/schema";
import { Choice } from "./Choice";
import { ModelMarker } from "./ModelMarker";
import { NumberInput } from "./NumberInput";

interface Props {
  filters: Filters;
  onChange: (changed: Partial<Filters>) => void;
  /** What an ID looks like. */
  example: string;
}

export function CustomerFilters({ filters, onChange, example }: Props) {
  const id = useId();
  return (
    <search className="filters">
      <Choice
        legend="Model"
        value={filters.model}
        onChange={(model) => onChange({ model })}
        options={MODEL_IDS.map((model) => ({ value: model, label: <><ModelMarker model={model} />{MODEL_NAMES[model]}</> }))}
      />
      <div className="field">
        <label htmlFor={`${id}-search`}>Search by ID</label>
        <input
          id={`${id}-search`} className="num" type="search" placeholder={example} autoComplete="off"
          value={filters.search} onChange={(event) => onChange({ search: event.target.value })}
        />
      </div>
      <div className="field">
        <label htmlFor={`${id}-band`}>Risk band</label>
        <select id={`${id}-band`} value={filters.band} onChange={(event) => onChange({ band: event.target.value as Filters["band"] })}>
          <option value="ALL">All bands</option>
          {[...BANDS].reverse().map((band) => <option key={band}>{band}</option>)}
        </select>
      </div>
      <div className="field">
        <label htmlFor={`${id}-low`}>Lowest score</label>
        <NumberInput id={`${id}-low`} value={filters.low} min={0} max={1} step={0.05} digits={2} onChange={(low) => onChange({ low })} />
      </div>
      <div className="field">
        <label htmlFor={`${id}-high`}>Highest score</label>
        <NumberInput id={`${id}-high`} value={filters.high} min={0} max={1} step={0.05} digits={2} onChange={(high) => onChange({ high })} />
      </div>
      <div className="field">
        <label htmlFor={`${id}-sort`}>Order</label>
        <select id={`${id}-sort`} value={filters.sort} onChange={(event) => onChange({ sort: event.target.value as Sort })}>
          {Object.entries(SORTS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </div>
    </search>
  );
}
