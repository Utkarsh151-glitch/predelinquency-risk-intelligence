import type { PlotOptions } from "@observablehq/plot";
import { useEffect, useRef, useState } from "react";
import { Responsive } from "./Responsive";

export type PlotLibrary = typeof import("@observablehq/plot");
export type DrawPlot = (Plot: PlotLibrary, width: number) => PlotOptions;

interface Props {
  /** What the chart shows, in one or two sentences for screen readers. */
  label: string;
  height: number;
  /** Define it outside the component or with useCallback, because a new function redraws the chart. */
  draw: DrawPlot;
}

/** Observable Plot, downloaded only when a page draws a chart with it. */
export function PlotChart({ label, height, draw }: Props) {
  return (
    <Responsive minHeight={height}>
      {(width) => <PlotFigure label={label} height={height} draw={draw} width={width} />}
    </Responsive>
  );
}

function PlotFigure({ label, height, draw, width }: Props & { width: number }) {
  const box = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let current = true;
    import("@observablehq/plot").then(
      (Plot) => {
        if (!current) return;
        const chart = Plot.plot({ width, height, style: "font-size: 14px; overflow: visible", ...draw(Plot, width) });
        chart.setAttribute("aria-hidden", "true"); // the box around it has the full description
        box.current?.replaceChildren(chart);
      },
      () => current && setFailed(true),
    );
    return () => {
      current = false;
    };
  }, [draw, height, width]);
  if (failed) return <p className="note">The chart couldn’t be loaded. “Show data” has the same numbers.</p>;
  return <div ref={box} className="plot" role="img" aria-label={label} />;
}
