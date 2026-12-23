import { lazy, Suspense, useState } from "react";
import { Link, NavLink } from "react-router";
import { ILLUSTRATIVE_PAGE, REPORT_PAGES, type PageInfo } from "../pages/registry";
import { SITE_NAME } from "../site";
import { ThemeToggle } from "./ThemeToggle";

// Like the page itself, this link is not in the public build.
const LocalLink = import.meta.env.DEV ? lazy(() => import("../local/LocalLink")) : null;

export function Header() {
  const [open, setOpen] = useState(false);
  const item = ({ path, nav }: PageInfo) => (
    <NavLink to={path} end={path === "/"} onClick={() => setOpen(false)}>
      {nav}
    </NavLink>
  );
  return (
    <header className="header">
      <div className="page header-row">
        <Link to="/" className="site-name" onClick={() => setOpen(false)}>
          {SITE_NAME}
        </Link>
        <nav id="contents" aria-label="Pages" className={open ? "nav open" : "nav"}>
          <ul>
            {REPORT_PAGES.map((page) => (
              <li key={page.path}>{item(page)}</li>
            ))}
            <li className="nav-apart">{item(ILLUSTRATIVE_PAGE)}</li>
            {LocalLink && <Suspense fallback={null}><LocalLink onClick={() => setOpen(false)} /></Suspense>}
          </ul>
        </nav>
        <button
          type="button"
          className="button contents-button"
          aria-expanded={open}
          aria-controls="contents"
          onClick={() => setOpen(!open)}
        >
          {open ? "Close" : "Contents"}
        </button>
        <ThemeToggle />
      </div>
    </header>
  );
}
