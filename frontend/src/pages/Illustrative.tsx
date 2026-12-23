import { use, useId, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { Choice } from "../components/Choice";
import { DataTable } from "../components/DataTable";
import { IllustrativeLabel } from "../components/IllustrativeLabel";
import { ModelMarker } from "../components/ModelMarker";
import { NumberInput } from "../components/NumberInput";
import { RiskBadge } from "../components/RiskBadge";
import { BANDS } from "../data/bands";
import { DEFAULTS, matching, pageOf, readFilters, SORTS, writeFilters, type Filters, type Sort } from "../data/explorer";
import { decimal, integer } from "../data/format";
import { illustrativeList } from "../data/illustrativeFiles";
import { MODEL_NAMES } from "../data/models";
import { MODEL_IDS } from "../data/schema";
import { pageAt } from "./registry";

export default function Illustrative() {
  const list = use(illustrativeList());
  const [params, setParams] = useSearchParams();
  // The address keeps the filters, so going back from a customer returns to the same list.
  const [filters, setFilters] = useState(() => readFilters(params));
  const change = (changed: Partial<Filters>) => {
    const next = { ...filters, page: 1, ...changed };
    setFilters(next);
    setParams(writeFilters(next), { replace: true });
  };
  const found = useMemo(() => matching(list, filters), [list, filters]);
  const { page, pages, start, rows } = pageOf(found, filters.page);
  const id = useId();
  const total = integer(list.statements.length);

  return (
    <>
      <IllustrativeLabel />
      <div className="page-head">
        <h1>{pageAt("/illustrative").title}</h1>
        <p>
          The real customers’ data can’t be published, so these {total} were generated to show how the models score one
          customer at a time. Open one to see its reasons and to change its statements.
        </p>
      </div>

      <search className="filters">
        <Choice
          legend="Model"
          value={filters.model}
          onChange={(model) => change({ model })}
          options={MODEL_IDS.map((model) => ({ value: model, label: <><ModelMarker model={model} />{MODEL_NAMES[model]}</> }))}
        />
        <div className="field">
          <label htmlFor={`${id}-search`}>Search by ID</label>
          <input
            id={`${id}-search`} className="num" type="search" placeholder="ILL-0427" autoComplete="off"
            value={filters.search} onChange={(event) => change({ search: event.target.value })}
          />
        </div>
        <div className="field">
          <label htmlFor={`${id}-band`}>Risk band</label>
          <select id={`${id}-band`} value={filters.band} onChange={(event) => change({ band: event.target.value as Filters["band"] })}>
            <option value="ALL">All bands</option>
            {[...BANDS].reverse().map((band) => <option key={band}>{band}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor={`${id}-low`}>Lowest score</label>
          <NumberInput id={`${id}-low`} value={filters.low} min={0} max={1} step={0.05} digits={2} onChange={(low) => change({ low })} />
        </div>
        <div className="field">
          <label htmlFor={`${id}-high`}>Highest score</label>
          <NumberInput id={`${id}-high`} value={filters.high} min={0} max={1} step={0.05} digits={2} onChange={(high) => change({ high })} />
        </div>
        <div className="field">
          <label htmlFor={`${id}-sort`}>Order</label>
          <select id={`${id}-sort`} value={filters.sort} onChange={(event) => change({ sort: event.target.value as Sort })}>
            {Object.entries(SORTS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </div>
      </search>

      <div className="results">
        <p role="status">
          <strong>{integer(found.length)}</strong> of {total} illustrative customers match
        </p>
        {found.length === 0 ? (
          <p>
            No customer fits all the filters.{" "}
            <button type="button" className="button" onClick={() => change(DEFAULTS)}>Clear the filters</button>
          </p>
        ) : (
          <>
            <DataTable
              stacked
              caption={`Scores are ${MODEL_NAMES[filters.model]}’s probability of default, relative to this subsampled dataset. The strongest reason is the feature group that moved LightGBM’s score most.`}
              rows={rows}
              columns={[
                { header: "ID", cell: (row) => <Link className="num" to={`/illustrative/${row.id}`}>{row.id}</Link> },
                { header: "Score", numeric: true, cell: (row) => decimal(row.probability) },
                { header: "Band", cell: (row) => <RiskBadge band={row.band} /> },
                { header: "Statements", numeric: true, cell: (row) => row.statements },
                {
                  header: "Strongest reason",
                  cell: (row) => (
                    <>
                      {row.reason} <span aria-hidden="true">{row.raises ? "↑" : "↓"}</span>
                      <span className="visually-hidden">{row.raises ? "raises the score" : "lowers the score"}</span>
                    </>
                  ),
                },
              ]}
            />
            <nav className="paging" aria-label="Pages of customers">
              <button type="button" className="button" disabled={page === 1} onClick={() => change({ page: page - 1 })}>Previous</button>
              <span className="note">{integer(start + 1)} to {integer(start + rows.length)} of {integer(found.length)}</span>
              <button type="button" className="button" disabled={page === pages} onClick={() => change({ page: page + 1 })}>Next</button>
            </nav>
          </>
        )}
      </div>
    </>
  );
}
