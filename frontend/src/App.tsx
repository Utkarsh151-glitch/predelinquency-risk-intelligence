import { lazy } from "react";
import { BrowserRouter, Route, Routes } from "react-router";
import { SiteData } from "./data/SiteData";
import { Layout } from "./layout/Layout";
import { NotFound } from "./pages/NotFound";
import { Pending } from "./pages/Pending";
import { PUBLIC_PAGES } from "./pages/registry";

// In the public build this condition is false, so the page and its code are left out.
const Components = import.meta.env.DEV ? lazy(() => import("./pages/Components")) : null;

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route element={<SiteData />}>
          {PUBLIC_PAGES.map(({ path, title }) => (
            <Route key={path} path={path} element={<Pending title={title} />} />
          ))}
          {Components && <Route path="/components" element={<Components />} />}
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
