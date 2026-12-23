import type { ReactNode } from "react";
import { ModelMarker } from "../components/ModelMarker";
import { NextPage } from "../components/PageLinks";
import { Section } from "../components/Section";
import { day, integer, percent } from "../data/format";
import { useSite } from "../data/SiteData";
import { FOOTER_LINKS, repositoryCommit, repositoryFile } from "../site";
import { pageAt } from "./registry";

function Step({ title, children }: { title: string; children: ReactNode }) {
  return (
    <li>
      <strong>{title}</strong>
      {children}
    </li>
  );
}

export default function Method() {
  const { dataset, evaluation } = useSite();
  const { train, val, test } = dataset.splits;
  return (
    <>
      <div className="page-head">
        <h1>{pageAt("/method").title}</h1>
        <p>How the results on this site were made, what keeps them honest, and where they stop being useful.</p>
      </div>

      <Section heading="Every modelling choice was fixed before the test data was used">
        <ol className="pipeline" aria-label="Steps from the raw data to the final result">
          <Step title="Download">
            <span>{integer(dataset.statements)} statements from Kaggle</span>
          </Step>
          <Step title="Convert and check">
            <span>Smaller files, compared with the original</span>
          </Step>
          <Step title="Split by customer">
            <span>{integer(train)} train</span>
            <span>{integer(val)} validation</span>
            <span>{integer(test)} test</span>
          </Step>
          <Step title="Train two models">
            <span className="pipeline-model"><ModelMarker model="lightgbm" /> LightGBM</span>
            <span className="pipeline-model"><ModelMarker model="gru" /> GRU</span>
          </Step>
          <Step title="Blend and calibrate">
            <span className="pipeline-model"><ModelMarker model="ensemble" /> Ensemble</span>
            <span>on validation only</span>
          </Step>
          <Step title="One test run">
            <span>{day(evaluation.evaluated_on)}</span>
          </Step>
        </ol>
        <p>
          <a href={repositoryFile("docs/PHASE4_PLAN.md")}>The plan for the test</a> was committed first. It fixed the models,
          the blend weight of {evaluation.gru_weight.toFixed(2)}, the metrics, and the promise to publish all three results
          whatever they show. The test then ran from{" "}
          <a href={repositoryCommit(evaluation.code_commit)}>this version of the code</a>.
        </p>
      </Section>

      <Section heading="What was checked">
        <ul className="points">
          <li><strong>No customer is in two splits.</strong> A test fails if one ever is.</li>
          <li>
            <strong>Nothing was learned from the test customers.</strong> The models and the scaling come from training
            customers. Tuning, the blend weight and calibration come from validation customers.
          </li>
          <li>
            <strong>The test ran once.</strong> The script refuses to run twice, and stops if a model file isn’t the one
            named in the plan.
          </li>
          <li>
            <strong>The converted data matches the original.</strong> Row counts, customers, missing values and sums were
            compared for the whole file, and a random sample was compared value by value.
          </li>
          <li>
            <strong>The metric is the official one.</strong> It was compared with Kaggle’s published version on random data,
            and a test checks it against a calculation by hand.
          </li>
          <li>
            <strong>This site can’t drift from the results.</strong> Every number comes from one generated file, and the tests
            compare the pages with the evaluation’s own output.
          </li>
        </ul>
      </Section>

      <Section heading="What these results don’t show">
        <ul className="points">
          <li>
            <strong>Real default rates.</strong> {percent(evaluation.default_rate)} of the test customers defaulted only
            because most non-defaulters were removed from the dataset.
          </li>
          <li>
            <strong>Other lenders or countries.</strong> The data is anonymized US card data from one company.
          </li>
          <li>
            <strong>Performance over time.</strong> All splits cover the same months, so later customers could be harder to
            predict.
          </li>
          <li>
            <strong>Fairness.</strong> The data has no demographic fields, so differences between groups can’t be checked.
          </li>
          <li>
            <strong>Causes.</strong> The reasons describe what the model used, not why someone defaults.
          </li>
          <li>
            <strong>Luck in training.</strong> The intervals cover the choice of test customers, not retraining the models.
          </li>
        </ul>
        <p>This is a portfolio project. It isn’t meant for real credit decisions.</p>
      </Section>

      <Section heading="Read more">
        <ul className="points">
          {FOOTER_LINKS.filter(({ label }) => ["Repository", "Model card", "Data rules"].includes(label)).map((link) => (
            <li key={link.label}><a href={link.href}>{link.label}</a></li>
          ))}
        </ul>
      </Section>

      <NextPage path="/method" />
    </>
  );
}
