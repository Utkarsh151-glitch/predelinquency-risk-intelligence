// @vitest-environment node
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import published from "../public/data/site.json";
import { parseSite } from "../src/data/load";
import { PUBLIC_PAGES } from "../src/pages/registry";
import { IMAGE_SIZE, imageDescription, imagePng, imageSvg, pageHtml, siteUrl, unpackFonts } from "./previews";

const css = readFileSync("src/styles/tokens.css", "utf8");
const site = parseSite(published);
const image = { url: "https://example.com/preview.png", alt: 'An "alt" text' };

describe("page tags", () => {
  const template = readFileSync("index.html", "utf8");
  it.each(PUBLIC_PAGES)("$path has its own title, description and address", (page) => {
    const html = pageHtml(template, page, "https://example.com", image);
    expect(html).toContain(`<title>${page.title} | Pre-delinquency risk</title>`);
    expect(html).toContain(`<meta property="og:description" content="${page.description}" />`);
    expect(html).toContain(`<meta property="og:url" content="https://example.com${page.path}" />`);
    expect(html).toContain('<meta name="twitter:card" content="summary_large_image" />');
    expect(html).toContain('content="An &quot;alt&quot; text"');
  });
  it("keeps the 404 page out of search engines", () => {
    const html = pageHtml(template, undefined, "https://example.com", image);
    expect(html).toContain('<meta name="robots" content="noindex" />');
    expect(html).not.toContain("og:image");
  });
  it("uses Vercel's production address when there is one", () => {
    expect(siteUrl({ VERCEL_PROJECT_PRODUCTION_URL: "risk.example" })).toBe("https://risk.example");
    expect(siteUrl({ SITE_URL: "https://mine.example" })).toBe("https://mine.example");
  });
});

describe("preview image", () => {
  it("shows the numbers in the data file", () => {
    const svg = imageSvg(site, css);
    for (const id of ["lightgbm", "gru", "ensemble"] as const) {
      const value = site.models[id].amex_metric.value.toFixed(3);
      expect(svg).toContain(value);
      expect(imageDescription(site)).toContain(value);
    }
    expect(svg).not.toContain("var(");
  });
  it("changes when the data changes", () => {
    const changed = structuredClone(site);
    changed.models.gru.amex_metric.value = 0.7888;
    expect(imageSvg(changed, css)).toContain("0.789");
  });
  it("gets three different fonts", async () => {
    const folder = mkdtempSync(join(tmpdir(), "fonts-test-"));
    const contents = (await unpackFonts(folder)).map((file) => readFileSync(file).toString("base64"));
    rmSync(folder, { recursive: true });
    expect(new Set(contents).size).toBe(3);
  });
  it("is a PNG of the size preview tools expect", async () => {
    const png = await imagePng(imageSvg(site, css));
    expect(png.subarray(1, 4).toString()).toBe("PNG");
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([IMAGE_SIZE.width, IMAGE_SIZE.height]);
  });
});
