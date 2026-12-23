import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync("src/styles/tokens.css", "utf8");
const colours = (block: string) => Object.fromEntries([...block.matchAll(/--([\w-]+): (#[0-9a-f]{6})/g)].map((m) => [m[1], m[2]!]));
const [light, dark] = css.split(':root[data-theme="dark"]') as [string, string];
const themes = { light: colours(light), dark: colours(dark) };

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contrast = (a: string, b: string) => {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (high + 0.05) / (low + 0.05);
};

describe.each(Object.entries(themes))("%s theme", (_, theme) => {
  const colour = (name: string) => theme[name]!;
  it("defines the same colours as the other theme", () =>
    expect(Object.keys(theme).sort()).toEqual(Object.keys(themes.light).sort()));
  it.each(["ink", "muted", "accent"])("%s is readable as text", (name) => {
    expect(contrast(colour(name), colour("surface"))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(colour(name), colour("panel"))).toBeGreaterThanOrEqual(4.5);
  });
  it.each(["axis", "lightgbm", "gru", "ensemble"])("%s is visible as a mark", (name) =>
    expect(contrast(colour(name), colour("surface"))).toBeGreaterThanOrEqual(3));
  it.each(["low", "medium", "high"])("the %s risk badge is readable", (band) =>
    expect(contrast(colour(`risk-${band}-text`), colour(`risk-${band}`))).toBeGreaterThanOrEqual(4.5));
  it("orders the risk bands by lightness, so they work in greyscale", () => {
    const steps = ["low", "medium", "high"].map((band) => contrast(colour(`risk-${band}`), colour("surface")));
    expect(steps[0]!).toBeLessThan(steps[1]!);
    expect(steps[1]!).toBeLessThan(steps[2]!);
  });
  it("gives high risk the strongest colour, not the palest", () => {
    const strength = (band: string) => {
      const channels = [1, 3, 5].map((i) => parseInt(colour(`risk-${band}`).slice(i, i + 2), 16));
      return Math.max(...channels) - Math.min(...channels);
    };
    expect(strength("high")).toBeGreaterThan(strength("medium"));
    expect(strength("medium")).toBeGreaterThan(strength("low"));
  });
});
