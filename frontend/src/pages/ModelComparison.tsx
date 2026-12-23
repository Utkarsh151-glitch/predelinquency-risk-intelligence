import { IntervalChart } from "../charts/IntervalChart";
import { Responsive } from "../charts/Responsive";
import { ChartFrame } from "../components/ChartFrame";
import { DataTable } from "../components/DataTable";
import { NextPage } from "../components/PageLinks";
import { Section } from "../components/Section";
import { integer, range, signed } from "../data/format";
import { closenessHeading, comparisonHeading, otherRankingMetrics, recommendation, verdict } from "../data/headings";
import { differenceOf, estimateOf, METRICS } from "../data/metrics";
import { MODEL_NAMES } from "../data/models";
import type { ModelId, Site } from "../data/schema";
import { useSite } from "../data/SiteData";
import { pageAt } from "./registry";

const ORDER = ["ensemble", "lightgbm", "gru"] as const;
const CHALLENGERS = ["ensemble", "gru"] as const;

/** Every metric both models have. For the Brier score, a negative difference is the better one. */
function DifferenceTable({ site }: { site: Site }) {
  const rows = CHALLENGERS.flatMap((model) =>
    METRICS.flatMap((metric) => {
      const estimate = differenceOf(site, model, metric.key);
      return estimate ? [{ model, metric, estimate }] : [];
    }),
  );
  return (
    <DataTable
      caption="Difference from LightGBM on every metric both models have. For the Brier score, lower is better."
      rows={rows}
      columns={[
        { header: "Model", cell: (row) => MODEL_NAMES[row.model] },
        { header: "Metric", cell: (row) => row.metric.label },
        { header: "Difference", numeric: true, cell: (row) => signed(row.estimate.value) },
        { header: "95% interval", numeric: true, cell: (row) => range(row.estimate.interval, signed) },
        { header: "Result", cell: (row) => verdict(row.estimate.interval, row.metric.lowerIsBetter) },
      ]}
    />
  );
}

function MetricTable({ site }: { site: Site }) {
  const cell = (model: ModelId) => (metric: (typeof METRICS)[number]) => {
    const estimate = estimateOf(site, model, metric.key);
    if (!estimate) return "not applicable";
    return `${metric.format(estimate.value)} (${range(estimate.interval, metric.format)})`;
  };
  return (
    <DataTable
      caption="All numbers, with 95% intervals in brackets"
      rows={METRICS}
      columns={[
        { header: "Metric", cell: (metric) => metric.label },
        ...ORDER.map((model) => ({ header: MODEL_NAMES[model], numeric: true, cell: cell(model) })),
      ]}
    />
  );
}

export default function ModelComparison() {
  const site = useSite();
  const { evaluation } = site;
  const source = `${integer(evaluation.customers)} test customers, evaluated once.`;
  const gaps = CHALLENGERS.map((model) => {
    const estimate = site.differences[model].amex_metric;
    return { model, estimate, note: verdict(estimate.interval) };
  });

  return (
    <>
      <div className="page-head">
        <h1>{pageAt("/models").title}</h1>
        <p>
          LightGBM reads a table of summaries, such as each feature’s last value and average. The GRU reads the statements in
          order. The ensemble blends the two rankings, with a weight of {evaluation.gru_weight.toFixed(2)} on the GRU that was
          fixed before the test.
        </p>
      </div>

      <Section heading={comparisonHeading(site)}>
        <ChartFrame
          title="Difference from LightGBM in the weighted AmEx metric"
          subtitle="Both models are scored on the same resampled customers. Lines are 95% intervals."
          source={source}
          table={<DifferenceTable site={site} />}
        >
          <Responsive minHeight={184}>
            {(width) => (
              <IntervalChart
                rows={gaps}
                width={width}
                format={signed}
                tick={signed}
                axisTitle="Difference from LightGBM"
                sides={{ below: "worse", above: "better" }}
              />
            )}
          </Responsive>
        </ChartFrame>
        <p>
          An interval that crosses zero is a tie: the difference could be chance. The intervals come from{" "}
          {integer(evaluation.bootstrap_repeats)} resamples of the test customers.
        </p>
        <p>{otherRankingMetrics(site)}</p>
      </Section>

      <Section heading={closenessHeading(site)}>
        <ChartFrame
          title="Every metric for every model"
          subtitle="Lines are 95% intervals. Each chart has its own range, and none starts at zero."
          source={source}
          table={<MetricTable site={site} />}
          tableOpen
        >
          <div className="chart-grid">
            {METRICS.map((metric) => {
              const rows = ORDER.flatMap((model) => {
                const estimate = estimateOf(site, model, metric.key);
                return estimate ? [{ model, estimate }] : [];
              });
              return (
                <Responsive key={metric.key} minHeight={60 + rows.length * 50}>
                  {(width) => (
                    <IntervalChart
                      compact
                      rows={rows}
                      width={width}
                      format={metric.format}
                      tick={metric.tick}
                      axisTitle={metric.lowerIsBetter ? `${metric.label} (lower is better)` : metric.label}
                    />
                  )}
                </Responsive>
              );
            })}
          </div>
        </ChartFrame>
        <p>
          The riskiest 4% and 10% count every customer once. The weighted AmEx metric counts each non-defaulter{" "}
          {site.thresholds.weight} times, so its top 4% is a different group. The ensemble has no uncalibrated Brier score,
          because its blended ranking isn’t a probability, and the GRU alone wasn’t calibrated.
        </p>
      </Section>

      <Section heading="Which one to use?">
        <p>{recommendation(site)}</p>
      </Section>

      <NextPage path="/models" />
    </>
  );
}
