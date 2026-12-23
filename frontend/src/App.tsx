import { lazy, type ComponentType } from "react";
import { BrowserRouter, Route, Routes } from "react-router";
import { SiteData } from "./data/SiteData";
import { Layout } from "./layout/Layout";
import { NotFound } from "./pages/NotFound";
import { PUBLIC_PAGES } from "./pages/registry";

const IllustrativeCustomer = lazy(() => import("./pages/IllustrativeCustomer"));

/** Each page downloads separately, so the Overview doesn't pay for the others. */
const PAGES: Record<string, ComponentType> = {
  "/": lazy(() => import("./pages/Overview")),
  "/models": lazy(() => import("./pages/ModelComparison")),
  "/performance": lazy(() => import("./pages/Performance")),
  "/calibration": lazy(() => import("./pages/Calibration")),
  "/drivers": lazy(() => import("./pages/Drivers")),
  "/data": lazy(() => import("./pages/Data")),
  "/method": lazy(() => import("./pages/Method")),
  "/illustrative": lazy(() => import("./pages/Illustrative")),
};

// In the public build this condition is false, so these pages and their code are left out.
const Components = import.meta.env.DEV ? lazy(() => import("./pages/Components")) : null;
const LocalCustomers = import.meta.env.DEV ? lazy(() => import("./local/Customers")) : null;
const LocalCustomer = import.meta.env.DEV ? lazy(() => import("./local/Customer")) : null;

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route element={<SiteData />}>
          {PUBLIC_PAGES.map(({ path }) => {
            const Page = PAGES[path]!;
            return <Route key={path} path={path} element={<Page />} />;
          })}
          <Route path="/illustrative/:id" element={<IllustrativeCustomer />} />
          {Components && <Route path="/components" element={<Components />} />}
          {LocalCustomers && <Route path="/local/customers" element={<LocalCustomers />} />}
          {LocalCustomer && <Route path="/local/customers/:id" element={<LocalCustomer />} />}
        </Route>
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  );
}
