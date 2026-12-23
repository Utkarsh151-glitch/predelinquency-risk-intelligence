import { createContext, use, useEffect, useState } from "react";
import { Outlet } from "react-router";
import { DataError } from "../pages/DataError";
import { loadSite, SiteDataError } from "./load";
import type { Site } from "./schema";

const SiteContext = createContext<Site | null>(null);

export function useSite(): Site {
  const site = use(SiteContext);
  if (!site) throw new Error("useSite needs SiteData around it");
  return site;
}

/** Loads the data file once. The pages inside are drawn only if it passes its check. */
export function SiteData() {
  const [site, setSite] = useState<Site | SiteDataError | null>(null);
  useEffect(() => {
    let current = true;
    loadSite()
      .catch((error: unknown) => (error instanceof SiteDataError ? error : new SiteDataError(String(error))))
      .then((result) => current && setSite(result));
    return () => {
      current = false;
    };
  }, []);
  if (site === null) return <p className="note">Loading results…</p>;
  if (site instanceof SiteDataError) return <DataError error={site} />;
  return (
    <SiteContext value={site}>
      <Outlet />
    </SiteContext>
  );
}
