import { PageLinks } from "../components/PageLinks";
import { REPORT_PAGES } from "./registry";

export function NotFound() {
  return (
    <div className="message">
      <p className="note num">404</p>
      <h1>There is no page at this address</h1>
      <p>The link may be old or mistyped. These pages exist:</p>
      <PageLinks pages={REPORT_PAGES} />
    </div>
  );
}
