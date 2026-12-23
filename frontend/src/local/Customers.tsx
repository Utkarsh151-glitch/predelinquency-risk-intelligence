import { useState } from "react";
import { useSearchParams } from "react-router";
import { CustomerFilters } from "../components/CustomerFilters";
import { CustomerTable } from "../components/CustomerTable";
import { RiskBadge } from "../components/RiskBadge";
import { PAGE_SIZE, readFilters, writeFilters, type Filters } from "../data/explorer";
import { integer } from "../data/format";
import { listAddress, pageSchema, toRow, useLocal } from "./api";
import { LocalLabel } from "./LocalLabel";

export default function Customers() {
  const [params, setParams] = useSearchParams();
  const [filters, setFilters] = useState(() => readFilters(params));
  const change = (changed: Partial<Filters>) => {
    const next = { ...filters, page: 1, ...changed };
    setFilters(next);
    setParams(writeFilters(next), { replace: true });
  };
  const { data, error } = useLocal(listAddress(filters, PAGE_SIZE), pageSchema);
  const pages = Math.max(1, Math.ceil((data?.total_customers ?? 0) / PAGE_SIZE));

  return (
    <>
      <LocalLabel />
      <div className="page-head">
        <h1>Local customers</h1>
        <p>A random sample of test customers, scored on this computer.</p>
      </div>
      <CustomerFilters filters={filters} onChange={change} example="0a1b2c" />
      <div className="results">
        {error && <p role="alert">{error}</p>}
        {data && (
          <>
            <p role="status"><strong>{integer(data.total_customers)}</strong> customers match the filters</p>
            <ul className="legend" aria-label="Risk bands of the matching customers">
              <li><RiskBadge band="HIGH" /> <span className="num">{integer(data.high_risk)}</span></li>
              <li><RiskBadge band="MEDIUM" /> <span className="num">{integer(data.medium_risk)}</span></li>
              <li><RiskBadge band="LOW" /> <span className="num">{integer(data.low_risk)}</span></li>
              <li className="note">These counts describe the matching customers, not the whole sample.</li>
            </ul>
            {data.customers.length > 0 && (
              <CustomerTable
                model={filters.model} rows={data.customers.map((customer) => toRow(customer, filters.model))}
                start={data.offset} total={data.total_customers} page={data.offset / PAGE_SIZE + 1} pages={pages}
                onPage={(page) => change({ page })} linkTo={(id) => `/local/customers/${id}`}
              />
            )}
          </>
        )}
      </div>
    </>
  );
}
