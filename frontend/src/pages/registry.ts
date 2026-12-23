import { SITE_NAME } from "../site";

/** Every public page, in menu order. The build also reads this list to write each page's link preview tags. */
export interface PageInfo {
  path: string;
  nav: string;
  title: string;
  description: string;
}

/** Read in order as one report. Each page ends with a link to the next. */
export const REPORT_PAGES: PageInfo[] = [
  {
    path: "/",
    nav: "Overview",
    title: "Which credit card customers will stop paying?",
    description: "LightGBM, a GRU and their blend, compared on held-out customers from the American Express default dataset.",
  },
  {
    path: "/models",
    nav: "Models",
    title: "Model comparison",
    description: "How the three models differ on every metric, with 95% intervals and paired comparisons.",
  },
  {
    path: "/performance",
    nav: "Performance",
    title: "Performance",
    description: "Measured ROC and precision-recall curves, and what each cut-off would find and miss.",
  },
  {
    path: "/calibration",
    nav: "Calibration",
    title: "Calibration",
    description: "Whether predicted risk matches what happened to held-out customers.",
  },
  {
    path: "/drivers",
    nav: "Drivers",
    title: "What drives risk",
    description: "Which groups of statement features carry the most weight in the LightGBM model.",
  },
  {
    path: "/data",
    nav: "Data",
    title: "The data",
    description: "What the American Express default dataset contains, what is missing and how it was sampled.",
  },
  {
    path: "/method",
    nav: "Method",
    title: "Method",
    description: "How the models were trained and tested, which choices were fixed in advance, and the limits.",
  },
];

/** A demonstration and not a result, so it stands apart in the menu. */
export const ILLUSTRATIVE_PAGE: PageInfo = {
  path: "/illustrative",
  nav: "Illustrative customers",
  title: "Illustrative customers",
  description: "Generated customers, not real people, scored by the models trained on real data.",
};

export const PUBLIC_PAGES = [...REPORT_PAGES, ILLUSTRATIVE_PAGE];

export function pageAt(path: string): PageInfo {
  const page = PUBLIC_PAGES.find((p) => p.path === path);
  if (!page) throw new Error(`No page at ${path}`);
  return page;
}

/** The page at an address, or undefined if there is none. */
export function pageFor(path: string): PageInfo | undefined {
  if (import.meta.env.DEV && path.startsWith("/local/")) return { path, nav: "", title: "Local customers", description: "" };
  const customer = /^\/illustrative\/(ILL-\d{4})$/.exec(path)?.[1];
  if (customer) return { ...ILLUSTRATIVE_PAGE, path, title: `Illustrative customer ${customer}` };
  return PUBLIC_PAGES.find((page) => page.path === path);
}

export const documentTitle = (page?: PageInfo) => `${page?.title ?? "Page not found"} | ${SITE_NAME}`;
