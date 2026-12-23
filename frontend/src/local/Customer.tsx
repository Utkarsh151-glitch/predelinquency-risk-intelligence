import { use, useMemo } from "react";
import { Link, useParams } from "react-router";
import { HistoryCharts } from "../components/HistoryCharts";
import { ReasonsChart } from "../components/ReasonsChart";
import { ScoreLine } from "../components/ScoreLine";
import { Section } from "../components/Section";
import type { Band } from "../data/bands";
import { month } from "../data/format";
import { historyGroups } from "../data/history";
import { illustrativeList } from "../data/illustrativeFiles";
import { customerSchema, useLocal, type LocalCustomer } from "./api";
import { LocalLabel } from "./LocalLabel";

const withBand = ({ probability, risk_level: band }: { probability: number; risk_level: Band }) => ({ probability, band });

function Details({ customer }: { customer: LocalCustomer }) {
  const { limits, groups } = use(scale());
  const { dates, features } = customer.history;
  const reasons = useMemo(
    () => customer.reasons.map(({ group, contribution }) => ({ name: group, value: contribution, original: contribution })),
    [customer],
  );
  const history = useMemo(
    () => historyGroups(
      { groups, features: features.map(({ name, group }) => ({ name, group, limits: limits(name) })) },
      { history: features.map((feature) => feature.values) },
    ),
    [features, groups, limits],
  );
  const { lightgbm, gru, ensemble } = customer.scores;
  return (
    <>
      <div className="page-head">
        <h1 className="num customer-id">{customer.customer_id}</h1>
        <ScoreLine scores={{ lightgbm: withBand(lightgbm), gru: withBand(gru), ensemble: withBand(ensemble) }} />
        <p className="note">
          Scores are probabilities of default, relative to this subsampled dataset. Statements: {dates.length}, from{" "}
          {month(dates[0]!)} to {month(dates.at(-1)!)}.
        </p>
      </div>
      <Section heading="Why this score?">
        <ReasonsChart reasons={reasons} />
      </Section>
      <Section heading="Statement history">
        <HistoryCharts groups={history} source="your own copy of the data." />
      </Section>
    </>
  );
}

/** The real range of each feature is published with the illustrative customers. */
let published: Promise<{ groups: string[]; limits: (name: string) => [number, number] }> | undefined;
const scale = () =>
  (published ??= illustrativeList().then(({ groups, features }) => ({
    groups,
    limits: (name) => {
      const feature = features.find((candidate) => candidate.name === name);
      if (!feature) throw new Error(`No range for ${name}. Run scripts/build_customer_db.py again.`);
      return feature.limits;
    },
  })));

export default function Customer() {
  const { id = "" } = useParams();
  const { data, error } = useLocal(`/customers/${encodeURIComponent(id)}`, customerSchema);
  return (
    <>
      <LocalLabel />
      {error && <div className="message" role="alert"><h1>This customer can’t be shown</h1><p>{error}</p></div>}
      {data ? <Details customer={data} /> : !error && <p className="note">Loading…</p>}
      <p className="next-page"><Link to="/local/customers">All local customers</Link></p>
    </>
  );
}
