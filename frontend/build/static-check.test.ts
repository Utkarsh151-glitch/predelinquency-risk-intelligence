// @vitest-environment node
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { privateContent } from "./static-check";

let folder: string;
const write = (name: string, content: string | Uint8Array) => {
  mkdirSync(join(folder, name, ".."), { recursive: true });
  writeFileSync(join(folder, name), content);
};
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "static-check-"));
  write("dist/index.html", "<title>Site</title>");
  write("dist/data/illustrative/00.json", '{"customers":[{"id":"ILL-0001"}]}');
});
afterEach(() => rmSync(folder, { recursive: true }));
const problems = () => privateContent(join(folder, "dist"), join(folder, "package"));

it("lets the site through", () => expect(problems()).toEqual([]));

it.each([
  ["a model file", "gru0.onnx", "x"],
  ["a statement file", "data/statements.f32", "x"],
  ["a database", "customers.db", "x"],
  ["an unexpected data file", "data/customers.json", "{}"],
  ["a real customer's ID", "data/site.json", `{"id":"${"0a1b2c3d".repeat(8)}"}`],
  ["trees in a script", "assets/index-abc.js", 'const m="tree_sizes=1 2"'],
  ["the scoring settings", "data/site.json", '{"prep": {"mean": []}}'],
  ["a local page", "assets/index-abc.js", '"Real customers from your own copy of the data. Local only."'],
])("refuses %s", (_, name, content) => {
  write(`dist/${name}`, content);
  expect(problems()).toHaveLength(1);
});

it("ignores the package's README, which links to the public repository", () => {
  const link = "https://github.com/Utkarsh151-glitch/predelinquency-risk-intelligence";
  write("package/README.md", `See ${link} for the code.`);
  write("dist/assets/index-abc.js", `const repository = "${link}"`);
  expect(problems()).toEqual([]);
});

it("recognizes part of the scoring package under another name", () => {
  const secret = Uint8Array.from({ length: 4000 }, (_, i) => (i * i * 31 + (i >> 3)) % 251);
  write("package/statements.f32", secret);
  expect(problems()).toEqual([]);
  write("dist/preview-01234567.png", secret.slice(1000, 3000));
  expect(problems()).toEqual(["preview-01234567.png: holds part of statements.f32"]);
});
