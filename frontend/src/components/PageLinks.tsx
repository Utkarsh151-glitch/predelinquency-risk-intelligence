import { Link } from "react-router";
import { REPORT_PAGES, type PageInfo } from "../pages/registry";

export function PageLinks({ pages }: { pages: PageInfo[] }) {
  return (
    <ul className="page-list">
      {pages.map(({ path, nav, description }) => (
        <li key={path}>
          <Link to={path}>{nav}</Link>
          <span>{description}</span>
        </li>
      ))}
    </ul>
  );
}

/** The report pages read in order, so each one ends with a link to the next. */
export function NextPage({ path }: { path: string }) {
  const next = REPORT_PAGES[REPORT_PAGES.findIndex((page) => page.path === path) + 1];
  if (!next) return null;
  return (
    <p className="next-page">
      Next: <Link to={next.path}>{next.title}</Link>
    </p>
  );
}
