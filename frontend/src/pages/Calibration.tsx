import { useMemo } from "react";
import { drawBinSizes, drawReliability } from "../charts/draw";
import { PlotChart } from "../charts/PlotChart";
import { ChartFrame } from "../components/ChartFrame";
import { DataTable } from "../components/DataTable";
import { NextPage } from "../components/PageLinks";
import { Section } from "../components/Section";
import { integer, percent, range } from "../data/format";
import {
  calibrationHeading, calibrationNote, calibrationSummary, calibrationTitle, hasCustomers, misses, type CalibratedModel,
} from "../data/headings";
import { MODEL_NAMES } from "../data/models";
import { useSite } from "../data/SiteData";
import { pageAt } from "./registry";

const MODELS = ["lightgbm", "ensemble"] as const;

function BinTable({ model }: { model: CalibratedModel }) {
  const site = useSite();
  return (
    <DataTable
      caption={`${MODEL_NAMES[model]}: predicted and observed risk in ten bins of equal width`}
      rows={site.calibration[model]}
      columns={[
        { header: "Predicted risk", cell: (bin) => <span className="num">{range([bin.from, bin.to], (v) => percent(v, 0))}</span> },
        { header: "Customers", numeric: true, cell: (bin) => integer(bin.customers) },
        { header: "Average predicted", numeric: true, cell: (bin) => (hasCustomers(bin) ? percent(bin.predicted) : "none") },
        { header: "Defaulted", numeric: true, cell: (bin) => (hasCustomers(bin) ? percent(bin.observed) : "none") },
        { header: "95% interval", numeric: true, cell: (bin) => (hasCustomers(bin) ? range(bin.interval, percent) : "none") },
        { header: "Result", cell: (bin) => (hasCustomers(bin) ? (misses(bin) ? "misses" : "matches") : "no customers") },
      ]}
    />
  );
}

function Reliability({ model }: { model: CalibratedModel }) {
  const site = useSite();
  const reliability = useMemo(() => drawReliability(site, model), [site, model]);
  const sizes = useMemo(() => drawBinSizes(site, model), [site, model]);
  const title = calibrationTitle(site, model);
  const gap = `The largest distance from perfect calibration is ${percent(calibrationSummary(site, model).largestGap)}.`;
  const ends = site.calibration[model][0]!.customers + site.calibration[model].at(-1)!.customers;
  return (
    <ChartFrame
      title={title}
      subtitle="Each mark is a bin of customers with similar predicted risk. Lines with caps are 95% intervals, and some are narrower than the mark."
      source={`${integer(site.evaluation.customers)} test customers, evaluated once.`}
      table={<BinTable model={model} />}
    >
      <div>
        <PlotChart height={400} draw={reliability} label={`Reliability diagram. ${title}. ${gap}`} />
        <PlotChart height={170} draw={sizes} label={`Customers in each bin. ${percent(ends / site.evaluation.customers, 0)} are in the first or the last bin.`} />
      </div>
    </ChartFrame>
  );
}

export default function Calibration() {
  const site = useSite();
  return (
    <>
      <div className="page-head">
        <h1>{pageAt("/calibration").title}</h1>
        <p>
          A model is calibrated if its probabilities mean what they say: of the customers given a risk of 30%, about 30%
          should default. The curve that turns scores into probabilities was fitted on validation customers, and is checked
          here on test customers.
        </p>
      </div>

      <Section heading={calibrationHeading(site)}>
        <div className="chart-pair">
          {MODELS.map((model) => <Reliability key={model} model={model} />)}
        </div>
        <p>{calibrationNote(site)}</p>
        <p className="note">
          {site.evaluation.probability_note} The GRU isn’t shown, because it wasn’t calibrated on its own.
        </p>
      </Section>

      <NextPage path="/calibration" />
    </>
  );
}
