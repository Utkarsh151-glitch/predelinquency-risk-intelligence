import { Suspense, useEffect, useRef } from "react";
import { Outlet, useLocation } from "react-router";
import { documentTitle, PUBLIC_PAGES } from "../pages/registry";
import { ErrorBoundary } from "./ErrorBoundary";
import { Footer } from "./Footer";
import { Header } from "./Header";

export function Layout() {
  const { pathname } = useLocation();
  const main = useRef<HTMLElement>(null);
  const shown = useRef(pathname);

  // After a menu click, start at the top and let screen readers and the Tab key continue from the new page.
  useEffect(() => {
    const path = pathname.replace(/(.)\/$/, "$1");
    document.title = documentTitle(PUBLIC_PAGES.find((page) => page.path === path));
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
