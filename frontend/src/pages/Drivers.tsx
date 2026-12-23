import { useMemo } from "react";
import { drawBars } from "../charts/draw";
import { PlotChart } from "../charts/PlotChart";
import { ChartFrame } from "../components/ChartFrame";
import { DataTable } from "../components/DataTable";
import { NextPage } from "../components/PageLinks";
import { Section } from "../components/Section";
import { featureBars, groupBars, groupsHeading, topFeatureHeading } from "../data/drivers";
import { decimal, integer } from "../data/format";
import { useSite } from "../data/SiteData";
import { pageAt } from "./registry";

const AXIS = "Mean absolute SHAP value, log-odds";
/** A small value is not zero, so it doesn’t get rounded to zero. */
const two = (value: number) => (value > 0 && value < 0.005 ? "<0.01" : decimal(value, 2));
const describe = (bars: { name: string; value: number }[]) => bars.map((bar) => `${bar.name} ${two(bar.value)}`).join(", ");

export default function Drivers() {
  const site = useSite();
  const groups = useMemo(() => groupBars(site), [site]);
  const features = useMemo(() => featureBars(site), [site]);
  const drawGroups = useMemo(() => drawBars(groups, { axis: AXIS, format: two, marginLeft: 92 }), [groups]);
  const drawFeatures = useMemo(() => drawBars(features, { axis: AXIS, format: two, marginLeft: 140 }), [features]);
  const source = `LightGBM on a fixed random sample of ${integer(site.drivers.customers)} test customers.`;
  const rows = [...features].sort((a, b) => b.value - a.value);

  return (
    <>
      <div className="page-head">
        <h1>{pageAt("/drivers").title}</h1>
        <p>
          SHAP values split each LightGBM score into the part every feature added or took away. Averaged over many customers,
          they show which features the model relies on.
        </p>
      </div>

      <Section heading={groupsHeading(site)}>
        <ChartFrame
          title="Importance of each feature group"
          subtitle="How far a group moves a score up or down on average. Bars start at zero."
          source={source}
          table={
            <DataTable
              caption="Importance by feature group. The length of the history isn’t a feature group, so it isn’t in the chart."
              rows={site.drivers.groups}
              columns={[
                { header: "Group", cell: (group) => group.name },
                { header: "Mean absolute SHAP", numeric: true, cell: (group) => decimal(group.mean_abs_shap, 4) },
              ]}
            />
          }
        >
          <PlotChart height={280} draw={drawGroups} label={`Importance by group: ${describe(groups)}.`} />
        </ChartFrame>
        <p>
          American Express anonymized the features, so only the group of each one is known, not what it measures.
        </p>
      </Section>

      <Section heading={topFeatureHeading(site)}>
        <ChartFrame
          title="The most important features in each group"
          subtitle="Same measure as above. Up to five features per group. Bars start at zero."
          source={source}
          table={
            <DataTable
              caption="The most important features, largest first"
              rows={rows}
              columns={[
                { header: "Group and feature", cell: (row) => row.name },
                { header: "Mean absolute SHAP", numeric: true, cell: (row) => decimal(row.value, 4) },
              ]}
            />
          }
        >
          <PlotChart height={720} draw={drawFeatures} label={`Importance by feature: ${describe(features)}.`} />
        </ChartFrame>
        <p>
          SHAP shows what the model uses, not what causes a default. When features carry similar information, the model can
          lean on one of them and leave the others looking unimportant.
        </p>
      </Section>

      <NextPage path="/drivers" />
    </>
  );
}
