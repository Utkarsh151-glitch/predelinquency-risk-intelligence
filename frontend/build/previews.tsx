/**
 * Link previews. Most preview tools don't run JavaScript, so every page needs its own tags in its own HTML file.
 * The image is the Overview's chart, drawn from the checked data file, so it can't differ from the page.
 */
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Resvg } from "@resvg/resvg-js";
import { renderToStaticMarkup } from "react-dom/server";
import { decompress } from "wawoff2";
import { describeIntervals, IntervalChart } from "../src/charts/IntervalChart";
import { integer } from "../src/data/format";
import { overviewHeading } from "../src/data/headings";
import { parseSite } from "../src/data/load";
import type { Site } from "../src/data/schema";
import { documentTitle, PUBLIC_PAGES, type PageInfo } from "../src/pages/registry";
import { SITE_NAME } from "../src/site";

export const IMAGE_SIZE = { width: 1200, height: 630 };
const MARGIN = 60;
const LINE_LENGTH = 44; // characters of the heading that fit on one line

const FONTS = ["ibm-plex-sans/files/ibm-plex-sans-latin-400-normal", "ibm-plex-sans/files/ibm-plex-sans-latin-600-normal",
  "ibm-plex-mono/files/ibm-plex-mono-latin-400-normal"];

/** Vercel sets the production address. The build also works anywhere else. */
export const siteUrl = (env = process.env) =>
  env.SITE_URL ?? `https://${env.VERCEL_PROJECT_PRODUCTION_URL ?? "barclays-predelinquency.vercel.app"}`;

const overviewRows = (site: Site) =>
  (["ensemble", "lightgbm", "gru"] as const).map((model) => ({ model, estimate: site.models[model].amex_metric }));

export const imageDescription = (site: Site) => `${overviewHeading(site)}. ${describeIntervals(overviewRows(site))}.`;

function wrap(text: string): string[] {
  const lines = [""];
  for (const word of text.split(" ")) {
    const longer = `${lines.at(-1)} ${word}`.trim();
    if (longer.length <= LINE_LENGTH) lines[lines.length - 1] = longer;
    else lines.push(word);
  }
  return lines;
}

/** Replaces var(--name) with the light theme's value, because the image has no stylesheet. */
function resolveTokens(svg: string, css: string): string {
  const light = css.split(':root[data-theme="dark"]')[0]!;
  return svg.replace(/var\(--([\w-]+)\)/g, (_, name: string) => {
    if (name === "sans" || name === "mono") return `IBM Plex ${name === "sans" ? "Sans" : "Mono"}`;
    const value = light.match(new RegExp(`--${name}: ([^;]+);`))?.[1];
    if (!value) throw new Error(`Unknown token --${name}`);
    return value;
  });
}

export function imageSvg(site: Site, css: string): string {
  const { width, height } = IMAGE_SIZE;
  const heading = wrap(overviewHeading(site));
  const chartWidth = 640;
  const chartTop = 172 + heading.length * 50;
  return resolveTokens(renderToStaticMarkup(
    <svg xmlns="http://www.w3.org/2000/svg" width={width} height={height} fontFamily="var(--sans)">
      <rect width={width} height={height} fill="var(--surface)" />
      <text x={MARGIN} y={72} fontSize={24} fill="var(--muted)">{SITE_NAME}</text>
      {heading.map((line, i) => (
        <text key={line} x={MARGIN} y={132 + i * 50} fontSize={42} fontWeight={600} fill="var(--ink)">{line}</text>
      ))}
      <text x={MARGIN} y={132 + heading.length * 50 - 8} fontSize={24} fill="var(--muted)">
        {`Tested on ${integer(site.evaluation.customers)} held-out customers. Lines are 95% intervals.`}
      </text>
      <g transform={`translate(${MARGIN} ${chartTop - 20}) scale(${(width - 2 * MARGIN) / chartWidth})`}>
        <IntervalChart rows={overviewRows(site)} width={chartWidth} axisTitle="Weighted AmEx metric" />
      </g>
    </svg>,
  ), css);
}

/** Unpacks the web fonts for the image. One at a time, because the unpacker reuses its memory between calls. */
export async function unpackFonts(folder: string): Promise<string[]> {
  const { resolve } = createRequire(import.meta.url);
  const files: string[] = [];
  for (const font of FONTS) {
    const file = join(folder, `${files.length}.ttf`);
    writeFileSync(file, await decompress(readFileSync(resolve(`@fontsource/${font}.woff2`))));
    files.push(file);
  }
  return files;
}

export async function imagePng(svg: string): Promise<Buffer> {
  const folder = mkdtempSync(join(tmpdir(), "preview-fonts-"));
  try {
    const fontFiles = await unpackFonts(folder);
    return Buffer.from(new Resvg(svg, { font: { fontFiles, loadSystemFonts: false } }).render().asPng());
  } finally {
    rmSync(folder, { recursive: true });
  }
}

const escape = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function pageHtml(template: string, page: PageInfo | undefined, url: string, image: { url: string; alt: string }) {
  const title = documentTitle(page);
  const tag = (kind: "name" | "property", name: string, content: string) => `<meta ${kind}="${name}" content="${escape(content)}" />`;
  const tags = page
    ? [
        tag("name", "description", page.description),
        `<link rel="canonical" href="${escape(new URL(page.path, url).href)}" />`,
        tag("property", "og:type", "website"),
        tag("property", "og:site_name", SITE_NAME),
        tag("property", "og:title", page.title),
        tag("property", "og:description", page.description),
        tag("property", "og:url", new URL(page.path, url).href),
        tag("property", "og:image", image.url),
        tag("property", "og:image:width", String(IMAGE_SIZE.width)),
        tag("property", "og:image:height", String(IMAGE_SIZE.height)),
        tag("property", "og:image:alt", image.alt),
        tag("name", "twitter:card", "summary_large_image"),
        tag("name", "twitter:title", page.title),
        tag("name", "twitter:description", page.description),
        tag("name", "twitter:image", image.url),
        tag("name", "twitter:image:alt", image.alt),
      ]
    : [tag("name", "robots", "noindex")];
  const placeholder = /<title>.*<\/title>/;
  if (!placeholder.test(template)) throw new Error("index.html has no <title> to replace");
  return template.replace(placeholder, () => [`<title>${escape(title)}</title>`, ...tags].join("\n    "));
}

export async function writePages(dist: string): Promise<void> {
  const site = parseSite(JSON.parse(readFileSync(join(dist, "data/site.json"), "utf8")));
  const png = await imagePng(imageSvg(site, readFileSync("src/styles/tokens.css", "utf8")));
  // Preview tools keep images for a long time, so a changed image needs a new address.
  const name = `preview-${createHash("sha256").update(png).digest("hex").slice(0, 8)}.png`;
  writeFileSync(join(dist, name), png);

  const url = siteUrl();
  const image = { url: new URL(name, url).href, alt: imageDescription(site) };
  const template = readFileSync(join(dist, "index.html"), "utf8");
  for (const page of PUBLIC_PAGES) {
    mkdirSync(join(dist, page.path), { recursive: true });
    writeFileSync(join(dist, page.path, "index.html"), pageHtml(template, page, url, image));
  }
  writeFileSync(join(dist, "404.html"), pageHtml(template, undefined, url, image));
  console.log(`Wrote ${PUBLIC_PAGES.length} pages, 404.html and ${name} (${Math.round(png.length / 1024)} KB) for ${url}`);
}
