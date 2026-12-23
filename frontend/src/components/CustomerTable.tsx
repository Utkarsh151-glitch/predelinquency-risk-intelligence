import { Link } from "react-router";
import type { Row } from "../data/explorer";
import { decimal, integer } from "../data/format";
import { MODEL_NAMES } from "../data/models";
import type { ModelId } from "../data/schema";
import { DataTable } from "./DataTable";
import { RiskBadge } from "./RiskBadge";

interface Props {
  model: ModelId;
  rows: Row[];
  /** Matching customers before the first row. */
  start: number;
  /** All matching customers. */
  total: number;
  page: number;
  pages: number;
  onPage: (page: number) => void;
  linkTo: (id: string) => string;
}

/** The IDs in the competition data have 64 characters. The first ones are enough to tell customers apart. */
const shorten = (id: string) => (id.length > 16 ? `${id.slice(0, 12)}…` : id);

/** One page of customers. */
export function CustomerTable({ model, rows, start, total, page, pages, onPage, linkTo }: Props) {
  return (
    <>
      <DataTable
        stacked
        caption={`Scores are ${MODEL_NAMES[model]}’s probability of default, relative to this subsampled dataset. The strongest reason is the feature group that moved LightGBM’s score most.`}
        rows={rows}
        columns={[
          { header: "ID", cell: (row) => <Link className="num" to={linkTo(row.id)}>{shorten(row.id)}</Link> },
          { header: "Score", numeric: true, cell: (row) => decimal(row.probability) },
          { header: "Band", cell: (row) => <RiskBadge band={row.band} /> },
          { header: "Statements", numeric: true, cell: (row) => row.statements },
          {
            header: "Strongest reason",
            cell: (row) => (
              <>
                {row.reason} <span aria-hidden="true">{row.raises ? "↑" : "↓"}</span>
                <span className="visually-hidden">{row.raises ? "raises the score" : "lowers the score"}</span>
              </>
            ),
          },
        ]}
      />
      <nav className="paging" aria-label="Pages of customers">
        <button type="button" className="button" disabled={page === 1} onClick={() => onPage(page - 1)}>Previous</button>
        <span className="note">{integer(start + 1)} to {integer(start + rows.length)} of {integer(total)}</span>
        <button type="button" className="button" disabled={page === pages} onClick={() => onPage(page + 1)}>Next</button>
      </nav>
    </>
  );
}
