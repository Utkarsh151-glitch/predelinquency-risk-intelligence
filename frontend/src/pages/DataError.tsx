import type { SiteDataError } from "../data/load";
import { repositoryFile } from "../site";

const SHOWN = 5;

export function DataError({ error }: { error: SiteDataError }) {
  const hidden = error.problems.length - SHOWN;
  return (
    <div className="message" role="alert">
      <h1>No results are shown, because the data file failed its check</h1>
      <p>
        Every number on this site comes from one file, which is checked each time the site opens. {error.message} Showing
        old or partial numbers instead would be misleading.
      </p>
      {error.problems.length > 0 && (
        <>
          <h2>What is wrong</h2>
          <ul className="problems num">
            {error.problems.slice(0, SHOWN).map((problem) => (
              <li key={problem}>{problem}</li>
            ))}
            {hidden > 0 && <li>and {hidden} more</li>}
          </ul>
        </>
      )}
      <p>
        The measured results are also in <a href={repositoryFile("docs/MODEL_CARD.md")}>the model card</a>.
      </p>
      <button type="button" className="button" onClick={() => window.location.reload()}>
        Try again
      </button>
    </div>
  );
}
