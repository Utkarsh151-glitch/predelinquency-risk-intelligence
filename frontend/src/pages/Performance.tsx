import { useMemo, useState } from "react";
import { drawCurve, type Curve, type CurveView } from "../charts/draw";
import { PlotChart } from "../charts/PlotChart";
import { ChartFrame } from "../components/ChartFrame";
import { Choice } from "../components/Choice";
import { DataTable } from "../components/DataTable";
import { ModelLegend } from "../components/ModelLegend";
import { NextPage } from "../components/PageLinks";
import { Section } from "../components/Section";
import { integer, percent } from "../data/format";
import { curveTitle, rankingHeading } from "../data/headings";
import { MODEL_NAMES } from "../data/models";
import { MODEL_IDS, type Site } from "../data/schema";
import { useSite } from "../data/SiteData";
import { pageAt } from "./registry";
import { ThresholdExplorer } from "./ThresholdExplorer";

const TEXT = {
  roc: {
    axis: "Non-defaulters flagged",
    caption: "Share of defaulters found, for each share of non-defaulters flagged by mistake",
    label: "ROC curves. All three models rise steeply and stay close together, far above the line for guessing.",
  },
  pr: {
    axis: "Defaulters found",
    caption: "Share of flagged customers who defaulted, for each share of defaulters found",
    label: "Precision-recall curves. All three models stay close together, far above the line for guessing.",
  },
} as const;

function CurveTable({ site, curve }: { site: Site; curve: Curve }) {
  const [grid, height] = curve === "roc" ? (["false_positive_rate", "tpr"] as const) : (["recall", "precision"] as const);
  return (
    <DataTable
      caption={TEXT[curve].caption}
      rows={site.curves[grid].map((x, i) => ({ x, i }))}
      columns={[
        { header: TEXT[curve].axis, cell: ({ x }) => <span className="num">{percent(x, 2)}</span> },
        ...MODEL_IDS.map((id) => ({
          header: MODEL_NAMES[id], numeric: true, cell: ({ i }: { i: number }) => percent(site.curves[id][height][i]!),
        })),
      ]}
    />
  );
}

function CurveChart({ site, curve, view }: { site: Site; curve: Curve; view: CurveView }) {
  const draw = useMemo(() => drawCurve(site, curve, view), [site, curve, view]);
  return (
    <ChartFrame
      title={curveTitle(site, curve)}
      subtitle={view === "full" ? "Both axes run from 0 to 100%." : "Zoomed in, so the axes don’t cover the full range."}
      source={`${integer(site.evaluation.customers)} test customers, evaluated once.`}
      table={<CurveTable site={site} curve={curve} />}
    >
      <PlotChart height={440} draw={draw} label={TEXT[curve].label} />
    </ChartFrame>
  );
}

export default function Performance() {
  const site = useSite();
  const [view, setView] = useState<CurveView>("full");
  return (
    <>
      <div className="page-head">
        <h1>{pageAt("/performance").title}</h1>
        <p>
          The models rank customers by risk. A bank would still have to choose a cut-off: who to contact, and who to leave
          alone. This page shows the ranking first, then what each cut-off would find and miss.
        </p>
      </div>

      <Section heading={rankingHeading(site)}>
        <ModelLegend />
        <Choice
          legend="View"
          value={view}
          onChange={setView}
          options={[
            { value: "full", label: "Full range" },
            { value: "zoomed", label: "Zoomed in, where the curves differ" },
          ]}
        />
        <div className="chart-pair">
          <CurveChart site={site} curve="roc" view={view} />
          <CurveChart site={site} curve="pr" view={view} />
        </div>
        <p>
          The marks show the riskiest 4% and 10% of customers. They count every customer once, unlike the 4% inside the
          weighted AmEx metric.
        </p>
      </Section>

      <Section heading="Move the cut-off to trade missed defaulters against false alarms">
        <ThresholdExplorer />
        <p>
          Every figure is read from the counts measured at that cut-off. The weighted view counts each non-defaulter{" "}
          {site.thresholds.weight} times, to make up for the ones Kaggle removed. That lowers precision, but not recall.
        </p>
        <p className="note">
          {site.evaluation.probability_note} The GRU’s probabilities weren’t calibrated, so the same cut-off can flag a
          different share of customers.
        </p>
      </Section>

      <NextPage path="/performance" />
    </>
  );
}
