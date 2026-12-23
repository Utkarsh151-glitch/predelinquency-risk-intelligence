import { useId, useState, type ReactNode } from "react";

interface Props {
  /** States the finding. */
  title: string;
  /** What is measured, the unit, and where the axis starts if not at zero. */
  subtitle: string;
  source: string;
  /** The same numbers as the chart, as a DataTable. */
  table: ReactNode;
  /** Open when the numbers are part of the page's story and not only a check. Narrow screens always start closed. */
  tableOpen?: boolean;
  children: ReactNode;
}

export function ChartFrame({ title, subtitle, source, table, tableOpen = false, children }: Props) {
  const [open, setOpen] = useState(() => tableOpen && window.matchMedia("(min-width: 900px)").matches);
  const titleId = useId();
  const tableId = useId();
  return (
    <figure className="chart-frame" aria-labelledby={titleId}>
      <div>
        <h3 id={titleId}>{title}</h3>
        <p className="note">{subtitle}</p>
      </div>
      {children}
      <div className="chart-foot">
        <p className="note">Source: {source}</p>
        <button
          type="button"
          className="button"
          aria-expanded={open}
          aria-controls={tableId}
          aria-describedby={titleId}
          onClick={() => setOpen(!open)}
        >
          {open ? "Hide data" : "Show data"}
        </button>
      </div>
      <div id={tableId} hidden={!open}>
        {open && table}
      </div>
    </figure>
  );
}
