import { IntervalChart } from "../charts/IntervalChart";
import { Responsive } from "../charts/Responsive";
import { ChartFrame } from "../components/ChartFrame";
import { IntervalTable } from "../components/IntervalTable";
import { MetricWithInterval } from "../components/MetricWithInterval";
import { PageLinks } from "../components/PageLinks";
import { Section } from "../components/Section";
import { decimal, integer, month, percent, range } from "../data/format";
import { overviewHeading, overviewReading } from "../data/headings";
import { useSite } from "../data/SiteData";
import { pageAt, REPORT_PAGES } from "./registry";

export default function Overview() {
  const site = useSite();
  const { evaluation, dataset, thresholds } = site;
  const rows = (["ensemble", "lightgbm", "gru"] as const).map((model) => ({ model, estimate: site.models[model].amex_metric }));
  const { precision_top_10pct: precision, recall_top_10pct: recall } = site.models.ensemble;
  const longest = Math.max(...dataset.statements_per_customer.map((bucket) => bucket.statements));

  return (
    <>
      <div className="page-head">
        <h1>{pageAt("/").title}</h1>
        <p>
          Three models read up to {longest} monthly statements and rank customers by their risk of default: not paying the
          amount due within 120 days of the latest statement.
        </p>
        <MetricWithInterval
          headline
          estimate={site.models.ensemble.amex_metric}
          label={`Ensemble, weighted AmEx metric on ${integer(evaluation.customers)} test customers`}
        />
        <p>
          This is the metric of the Kaggle competition the data comes from. It averages how well the model ranks all
          customers and how many defaulters it puts in the riskiest 4%. A perfect ranking scores 1.
        </p>
        <p id="in-practice">
          In practice: if a bank reviewed the riskiest 10% of these customers, as ranked by the ensemble,{" "}
          <strong>{percent(precision.value)} of them would really default</strong>, and they would include{" "}
          <strong>{percent(recall.value)} of all defaulters</strong>.
        </p>
        <p className="note">
          95% intervals: {range(precision.interval, percent)} and {range(recall.interval, percent)}. Both rates are relative to
          this subsampled dataset. A real portfolio has many more customers who pay, so fewer of the reviewed customers would
          default.
        </p>
      </div>

      <Section heading={overviewHeading(site)}>
        <ChartFrame
          title="Weighted AmEx metric of the three models"
          subtitle="Higher is better. Lines are 95% intervals. The axis doesn’t start at zero."
          source={`${integer(evaluation.customers)} test customers, evaluated once.`}
          table={<IntervalTable caption="Weighted AmEx metric" rows={rows} format={decimal} />}
        >
          <Responsive minHeight={216}>
            {(width) => <IntervalChart rows={rows} width={width} axisTitle="Weighted AmEx metric" />}
          </Responsive>
        </ChartFrame>
        <p>{overviewReading(site)}</p>
      </Section>

      <Section heading="The models learn from more than a year of real card statements">
        <dl className="facts">
          <div>
            <dt>Customers</dt>
            <dd>{integer(dataset.customers)}</dd>
          </div>
          <div>
            <dt>Monthly statements</dt>
            <dd>{integer(dataset.statements)}</dd>
          </div>
          <div>
            <dt>Period</dt>
            <dd>
              {month(dataset.first)} to {month(dataset.last)}
            </dd>
          </div>
        </dl>
        <p>
          American Express published the data, with every feature anonymized. {integer(dataset.splits.train)} customers were
          used for training and {integer(dataset.splits.val)} for choosing settings. The {integer(dataset.splits.test)} test
          customers were used once, at the end.
        </p>
      </Section>

      <Section heading="These are not real default rates">
        <p>
          The published data keeps only {percent(1 / thresholds.weight, 0)} of the customers who didn’t default, so{" "}
          {percent(dataset.default_rate)} of customers default here. Counting each of the others {thresholds.weight} times, as
          the metric does, gives {percent(dataset.weighted_default_rate)}.
        </p>
        <p>
          The test customers are a held-out part of the labelled training data. The scores can’t be compared with the Kaggle
          leaderboard, which uses other customers.
        </p>
      </Section>

      <Section heading="Read on">
        <PageLinks pages={REPORT_PAGES.slice(1)} />
      </Section>
    </>
  );
}
