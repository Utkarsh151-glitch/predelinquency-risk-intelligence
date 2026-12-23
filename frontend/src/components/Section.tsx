import { useId, type ReactNode } from "react";

/** One idea: a heading that states the finding, then the chart, then a sentence or two. */
export function Section({ heading, children }: { heading: string; children: ReactNode }) {
  const id = useId();
  return (
    <section className="section" aria-labelledby={id}>
      <h2 id={id}>{heading}</h2>
      {children}
    </section>
  );
}
