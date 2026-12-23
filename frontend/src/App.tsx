import { BrowserRouter, Route, Routes } from "react-router";
import { SiteData } from "./data/SiteData";
import { Layout } from "./layout/Layout";
import { NotFound } from "./pages/NotFound";
import { Pending } from "./pages/Pending";
import { PUBLIC_PAGES } from "./pages/registry";

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route element={<SiteData />}>
          {PUBLIC_PAGES.map(({ path, title }) => (
            <Route key={path} path={path} element={<Pending title={title} />} />
          ))}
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
