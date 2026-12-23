import { Suspense, useEffect, useRef } from "react";
import { Outlet, useLocation } from "react-router";
import { PUBLIC_PAGES } from "../pages/registry";
import { SITE_NAME } from "../site";
import { ErrorBoundary } from "./ErrorBoundary";
import { Footer } from "./Footer";
import { Header } from "./Header";

export const documentTitle = (path: string) => {
  const page = PUBLIC_PAGES.find((p) => p.path === path);
  return page ? `${page.title} | ${SITE_NAME}` : SITE_NAME;
};

export function Layout() {
  const { pathname } = useLocation();
  const main = useRef<HTMLElement>(null);
  const shown = useRef(pathname);

  // After a menu click, start at the top and let screen readers and the Tab key continue from the new page.
  useEffect(() => {
    document.title = documentTitle(pathname.replace(/(.)\/$/, "$1"));
    if (shown.current === pathname) return;
    shown.current = pathname;
    window.scrollTo(0, 0);
    main.current?.focus({ preventScroll: true });
  }, [pathname]);

  return (
    <>
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <Header />
      <main id="main" ref={main} tabIndex={-1} className="page main">
        <ErrorBoundary key={pathname}>
          <Suspense fallback={<p className="note">Loading…</p>}>
            <Outlet />
          </Suspense>
        </ErrorBoundary>
      </main>
      <Footer />
    </>
  );
}
