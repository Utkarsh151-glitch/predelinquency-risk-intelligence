/** Every reusable piece on one page, with the real data. Development only: the public build leaves it out. */
import { useMemo, useState } from "react";
import { drawGroups, drawRoc, type RocView } from "../charts/draw";
import { IntervalChart, type IntervalRow } from "../charts/IntervalChart";
import { PlotChart } from "../charts/PlotChart";
import { Responsive } from "../charts/Responsive";
import { ChartFrame } from "../components/ChartFrame";
import { Choice } from "../components/Choice";
import { DataTable } from "../components/DataTable";
import { MetricWithInterval } from "../components/MetricWithInterval";
import { ModelLegend } from "../components/ModelLegend";
import { ModelMarker } from "../components/ModelMarker";
import { RiskBadge } from "../components/RiskBadge";
import { Section } from "../components/Section";
import { SliderField } from "../components/SliderField";
import { decimal, integer, percent, range, signed } from "../data/format";
import {
  calibrationHeading, calibrationNote, comparisonHeading, overviewHeading, rankingHeading, recommendation, verdict,
} from "../data/headings";
import { MODEL_NAMES } from "../data/models";
import { MODEL_IDS, type ModelId } from "../data/schema";
import { useSite } from "../data/SiteData";

const ORDER = ["ensemble", "lightgbm", "gru"] as const;
const COLOURS = ["ink", "muted", "axis", "rule", "panel", "accent", "lightgbm", "gru", "ensemble"];

const intervalTable = (caption: string, rows: IntervalRow[], format: (value: number) => string) => (
  <DataTable
    caption={caption}
    rows={rows}
    columns={[
      { header: "Model", cell: (row) => MODEL_NAMES[row.model] },
      { header: "Value", numeric: true, cell: (row) => format(row.estimate.value) },
      { header: "95% interval", numeric: true, cell: (row) => range(row.estimate.interval, format) },
    ]}
  />
);

export default function Components() {
  const site = useSite();
  const [model, setModel] = useState<ModelId>("lightgbm");
  const [cutoff, setCutoff] = useState(0.5);
  const [view, setView] = useState<RocView>("full");
  const roc = useMemo(() => drawRoc(site, view), [site, view]);
  const groups = useMemo(() => drawGroups(site), [site]);

  const tested = `${integer(site.evaluation.customers)} test customers, evaluated once.`;
  const metric = ORDER.map((id) => ({ model: id, estimate: site.models[id].amex_metric }));
  const gaps = (["ensemble", "gru"] as const).map((id) => {
    const estimate = site.differences[id].amex_metric;
    return { model: id, estimate, note: verdict(estimate.interval) };
  });
  const row = Math.round(cutoff * 100) - 1;
  const counts = site.thresholds[model].raw;

  return (
    <>
      <div className="page-head">
        <h1>Every component on one page</h1>
        <p className="note">Development only. Numbers are the measured test results.</p>
      </div>

      <Section heading="Type, colour and links">
        <p>
          Body text is IBM Plex Sans at 17 px, in a column of up to 68 characters. Numbers that line up use{" "}
          <span className="num">IBM Plex Mono 0123456789</span>. A <a href="#main">link looks like this</a>.
        </p>
        <p className="note">Captions, axis labels and sources use this size and colour.</p>
        <ul className="legend" aria-label="Colours">
          {COLOURS.map((name) => (
            <li key={name}>
              <span aria-hidden="true" style={{ width: 24, height: 24, background: `var(--${name})`, border: "1px solid var(--rule)" }} />
              {name}
            </li>
          ))}
        </ul>
      </Section>

      <Section heading="Metric with interval, model legend and risk bands">
        <MetricWithInterval
          headline
          estimate={site.models.ensemble.amex_metric}
          label={`Ensemble, weighted AmEx metric on ${integer(site.evaluation.customers)} test customers`}
        />
        <MetricWithInterval estimate={site.models.lightgbm.roc_auc} label="LightGBM, ROC-AUC. The normal size." />
        <ModelLegend />
        <p>
          <RiskBadge band="LOW" /> <RiskBadge band="MEDIUM" /> <RiskBadge band="HIGH" />
        </p>
      </Section>

      <Section heading={overviewHeading(site)}>
        <ChartFrame
          title="Weighted AmEx metric of the three models"
          subtitle="Higher is better, and a perfect ranking scores 1. Lines are 95% intervals. The axis doesn’t start at zero."
          source={tested}
          table={intervalTable("Weighted AmEx metric", metric, decimal)}
        >
          <Responsive minHeight={216}>
            {(width) => <IntervalChart rows={metric} width={width} axisTitle="Weighted AmEx metric" />}
          </Responsive>
        </ChartFrame>
        <ChartFrame
          title={comparisonHeading(site)}
          subtitle="Difference in the weighted AmEx metric on the same resampled customers. Lines are 95% intervals."
          source={tested}
          table={intervalTable("Difference from LightGBM", gaps, signed)}
        >
          <Responsive minHeight={184}>
            {(width) => (
              <IntervalChart
                rows={gaps}
                width={width}
                format={signed}
                axisTitle="Difference from LightGBM"
                sides={{ below: "worse", above: "better" }}
              />
            )}
          </Responsive>
        </ChartFrame>
        <p>{recommendation(site)}</p>
      </Section>

      <Section heading={rankingHeading(site)}>
        <ChartFrame
          title="ROC curves of the three models almost overlap"
          subtitle="Share of defaulters found against share of non-defaulters flagged, for every cut-off."
          source={tested}
          table={
            <DataTable
              caption="Points on the ROC curve"
              rows={site.curves.false_positive_rate.map((x, i) => ({ x, i }))}
              columns={[
                { header: "Non-defaulters flagged", cell: ({ x }) => <span className="num">{percent(x, 2)}</span> },
                ...MODEL_IDS.map((id) => ({
                  header: MODEL_NAMES[id], numeric: true, cell: ({ i }: { i: number }) => percent(site.curves[id].tpr[i]!, 1),
                })),
              ]}
            />
          }
        >
          <ModelLegend />
          <Choice
            legend="View"
            value={view}
            onChange={setView}
            options={[{ value: "full", label: "Full range" }, { value: "zoomed", label: "Zoomed in" }]}
          />
          <div style={{ maxWidth: 520 }}>
            <PlotChart height={480} draw={roc} label="ROC curves. All three rise steeply and stay close together, far above the line for guessing." />
          </div>
        </ChartFrame>
      </Section>

      <Section heading="Controls">
        <Choice
          legend="Model"
          value={model}
          onChange={setModel}
          options={MODEL_IDS.map((id) => ({ value: id, label: <><ModelMarker model={id} />{MODEL_NAMES[id]}</> }))}
        />
        <SliderField label="Flag customers with a probability of at least" value={cutoff} min={0.01} max={0.99} step={0.01} digits={2} onChange={setCutoff} />
        <p aria-live="polite">
          At this cut-off, {MODEL_NAMES[model]} flags {percent(counts.flagged_share[row]!)} of customers and finds{" "}
          {percent(counts.recall[row]!)} of defaulters.
        </p>
        <p className="note">{site.evaluation.probability_note}</p>
        <p>
          <button type="button" className="button">A button</button>
        </p>
      </Section>

      <Section heading={calibrationHeading(site)}>
        <p>{calibrationNote(site)}</p>
        <ChartFrame
          title="Balance, delinquency and payment features carry most of the weight"
          subtitle="Mean absolute SHAP value of each feature group in LightGBM. Bars start at zero."
          source={`${integer(site.drivers.customers)} test customers.`}
          table={
            <DataTable
              caption="Importance by feature group"
              rows={site.drivers.groups}
              columns={[
                { header: "Group", cell: (group) => group.name },
                { header: "Mean absolute SHAP", numeric: true, cell: (group) => decimal(group.mean_abs_shap, 4) },
                { header: "Top features", cell: (group) => group.top.map((feature) => feature.name).join(", ") || "none" },
              ]}
            />
          }
        >
          <PlotChart height={280} draw={groups} label={`Importance by group: ${site.drivers.groups.map((g) => `${g.name} ${decimal(g.mean_abs_shap, 2)}`).join(", ")}.`} />
        </ChartFrame>
      </Section>
    </>
  );
}
