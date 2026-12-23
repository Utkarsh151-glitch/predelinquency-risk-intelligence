import type { ReactNode } from "react";
import { decimal, range } from "../data/format";
import type { Estimate } from "../data/schema";

interface Props {
  estimate: Estimate;
  label: ReactNode;
  format?: (value: number) => string;
  /** The one large number on the site is on the Overview. Everywhere else the number stays in the text size. */
  headline?: boolean;
}

/** A measured value that can't be shown without its interval. */
export function MetricWithInterval({ estimate, label, format = decimal, headline = false }: Props) {
  return (
    <div className={headline ? "metric metric-headline" : "metric"}>
      <p className="metric-value num">{format(estimate.value)}</p>
      <div>
        <p>{label}</p>
        <p className="note">
          95% interval {range(estimate.interval, format)}
        </p>
      </div>
    </div>
  );
}
