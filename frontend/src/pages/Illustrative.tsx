import { use, useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import { CustomerFilters } from "../components/CustomerFilters";
import { CustomerTable } from "../components/CustomerTable";
import { IllustrativeLabel } from "../components/IllustrativeLabel";
import { DEFAULTS, matching, pageOf, readFilters, writeFilters, type Filters } from "../data/explorer";
import { integer } from "../data/format";
import { illustrativeList } from "../data/illustrativeFiles";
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

      <CustomerFilters filters={filters} onChange={change} example="ILL-0427" />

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
          <CustomerTable
              model={filters.model} rows={rows} start={start} total={found.length} page={page} pages={pages}
              onPage={(next) => change({ page: next })} linkTo={(id) => `/illustrative/${id}`}
          />
        )}
      </div>
    </>
  );
}
