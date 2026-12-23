import { Link } from "react-router";
import { REPORT_PAGES } from "./registry";

export function NotFound() {
  return (
    <div className="message">
      <p className="note num">404</p>
      <h1>There is no page at this address</h1>
      <p>The link may be old or mistyped. These pages exist:</p>
      <ul className="page-list">
        {REPORT_PAGES.map(({ path, nav, description }) => (
          <li key={path}>
            <Link to={path}>{nav}</Link>
            <span>{description}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
