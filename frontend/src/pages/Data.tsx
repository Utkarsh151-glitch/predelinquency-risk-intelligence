import { useMemo } from "react";
import { drawBars, drawHistoryLengths, drawHistoryRates, drawShares } from "../charts/draw";
import { PlotChart } from "../charts/PlotChart";
import { ChartFrame } from "../components/ChartFrame";
import { DataTable } from "../components/DataTable";
import { NextPage } from "../components/PageLinks";
import { Section } from "../components/Section";
import { historyHeading, missingHeading, sampleHeading } from "../data/dataset";
import { integer, month, percent, range } from "../data/format";
import { useSite } from "../data/SiteData";
import { repositoryFile } from "../site";
import { pageAt } from "./registry";

export default function Data() {
  const site = useSite();
  const { dataset, thresholds } = site;
  const source = `all ${integer(dataset.customers)} labelled customers, ${month(dataset.first)} to ${month(dataset.last)}.`;
  const missing = useMemo(
    () => [...dataset.missing_by_group]
      .sort((a, b) => b.average_missing - a.average_missing)
      .map((group) => ({ ...group, value: group.average_missing })),
    [dataset],
  );
  const shares = useMemo(
    () => [
      { name: "In this dataset", value: dataset.default_rate },
      { name: `With the ${thresholds.weight}× weight`, value: dataset.weighted_default_rate },
    ],
    [dataset, thresholds.weight],
  );
  const drawLengths = useMemo(() => drawHistoryLengths(site), [site]);
  const drawRates = useMemo(() => drawHistoryRates(site), [site]);
  const drawMissing = useMemo(
    () => drawBars(missing, {
      axis: "Average share of missing values", format: percent, tick: (v) => percent(v, 0), marginLeft: 92,
    }),
    [missing],
  );
  const drawClasses = useMemo(() => drawShares(shares), [shares]);
  const [longest] = dataset.statements_per_customer.slice(-1);

  return (
    <>
      <div className="page-head">
        <h1>{pageAt("/data").title}</h1>
        <p>
          American Express published this anonymized data for a Kaggle competition. Each customer has up to{" "}
          {longest!.statements} monthly statements with {dataset.features} features. A customer counts as a defaulter if they
          didn’t pay the amount due within 120 days of their latest statement.
        </p>
      </div>

      <Section heading={historyHeading(site)}>
        <ChartFrame
          title="Customers and default rate, by number of statements"
          subtitle="Top: customers. Bottom: the share of them who defaulted, with 95% intervals, some narrower than the mark. Both start at zero."
          source={source}
          table={
            <DataTable
              caption="Customers and default rate by number of statements"
              rows={dataset.statements_per_customer}
              columns={[
                { header: "Statements", cell: (row) => <span className="num">{row.statements}</span> },
                { header: "Customers", numeric: true, cell: (row) => integer(row.customers) },
                { header: "Defaulted", numeric: true, cell: (row) => percent(row.default_rate) },
                { header: "95% interval", numeric: true, cell: (row) => range(row.interval, percent) },
              ]}
            />
          }
        >
          <div>
            <PlotChart height={220} draw={drawLengths} label={`Customers by number of statements. ${integer(longest!.customers)} have ${longest!.statements}.`} />
            <PlotChart height={280} draw={drawRates} label={`Default rate by number of statements. It is ${percent(longest!.default_rate)} for customers with ${longest!.statements}.`} />
          </div>
        </ChartFrame>
        <p>
          These are two charts and not one with a second axis, because the point where bars and dots cross would look
          meaningful but depend only on how the axes were scaled.
        </p>
      </Section>

      <Section heading={missingHeading(site)}>
        <ChartFrame
          title="Missing values by feature group"
          subtitle="Share of statements without a value, averaged over the features of each group. Bars start at zero."
          source={source}
          table={
            <DataTable
              caption="Missing values by feature group"
              rows={missing}
              columns={[
                { header: "Group", cell: (row) => row.name },
                { header: "Features", numeric: true, cell: (row) => row.features },
                { header: "Average missing", numeric: true, cell: (row) => percent(row.average_missing) },
                { header: "Features missing in over half", numeric: true, cell: (row) => row.over_half_missing },
              ]}
            />
          }
        >
          <PlotChart height={280} draw={drawMissing} label={`Average missing values: ${missing.map((row) => `${row.name} ${percent(row.value)}`).join(", ")}.`} />
        </ChartFrame>
        <p>
          LightGBM reads a missing value as it is. The GRU can’t, so it gets the training average instead, plus a flag for
          the features that are often missing. The few that are almost always missing were left out of the GRU.
        </p>
      </Section>

      <Section heading={sampleHeading(site)}>
        <ChartFrame
          title="Defaulters before and after undoing the sampling"
          subtitle="The filled part of each bar is the share of customers who defaulted."
          source={source}
          table={
            <DataTable
              caption="Share of customers who defaulted"
              rows={shares}
              columns={[
                { header: "Count", cell: (row) => row.name },
                { header: "Defaulted", numeric: true, cell: (row) => percent(row.value) },
              ]}
            />
          }
        >
          <PlotChart height={210} draw={drawClasses} label={shares.map((row) => `${row.name}, ${percent(row.value)} defaulted.`).join(" ")} />
        </ChartFrame>
        <p>
          Kaggle kept all defaulters but only 5% of the other customers, so the competition’s metric counts each non-defaulter{" "}
          {thresholds.weight} times. Every probability on this site is relative to the subsampled dataset and isn’t a real
          default rate.
        </p>
        <p>
          The data itself isn’t published here. <a href={repositoryFile("docs/DATA.md")}>The data rules</a> explain what this
          project shares and what it doesn’t.
        </p>
      </Section>

      <NextPage path="/data" />
    </>
  );
}
