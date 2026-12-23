import { Link } from "react-router";

/** On top of every page with an illustrative customer. It can't be closed, so no screenshot is without it. */
export function IllustrativeLabel() {
  return (
    <p className="illustrative-label" role="note">
      <strong>Illustrative customers:</strong> generated from aggregate statistics, not real people. These scores are real
      outputs of the models trained on real data; the models’ measured accuracy on real customers is on the{" "}
      <Link to="/performance">Performance page</Link>.
    </p>
  );
}
