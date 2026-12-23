/**
 * Stops a build whose public files hold anything private: model files, the scoring package, or data of a real customer.
 * Only known kinds of file are let through, so a new kind has to be allowed here on purpose.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";

const ALLOWED = [
  /^(index|404)\.html$/,
  /^[a-z]+\/index\.html$/,
  /^assets\/[\w-]+\.(js|css|woff2)$/,
  /^data\/site\.json$/,
  /^data\/illustrative\/(list|\d\d)\.json$/,
  /^preview-[0-9a-f]{8}\.png$/,
  /^favicon\.svg$/,
];

const PRIVATE: [what: string, pattern: RegExp][] = [
  ["an ID of a real customer", /(?<![0-9a-f])[0-9a-f]{64}(?![0-9a-f])/i],
  ["a column of the real data", /customer_ID|S_2["']/],
  ["LightGBM trees", /tree_sizes|split_feature|leaf_value=/],
  ["an ONNX model", /onnx/i],
  ["the settings of the scoring package", /"(prep|group_names|feature_infos)"\s*:/],
  ["a page that runs only locally", /Real customers from your own copy of the data|local-api/],
];

const PIECE = 48; // bytes: long enough that a match can't be chance
const PIECES = 200; // spread over each private file

/** Short pieces of every file in the scoring package, to look for in the public files. Its README holds public links. */
function fingerprints(folder: string): { file: string; piece: Buffer }[] {
  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && !entry.name.startsWith(".") && !entry.name.endsWith(".md"))
    .flatMap((entry) => {
      const bytes = readFileSync(join(entry.parentPath, entry.name));
      const step = Math.max(PIECE, Math.floor(bytes.length / PIECES));
      const pieces: { file: string; piece: Buffer }[] = [];
      for (let start = 0; start + PIECE <= bytes.length; start += step) {
        const piece = bytes.subarray(start, start + PIECE);
        if (new Set(piece).size > 12) pieces.push({ file: basename(entry.name), piece }); // skips runs of zeros or repeats
      }
      return pieces;
    });
}

/** Returns what is wrong, as "file: problem". An empty list means that the folder can be published. */
export function privateContent(folder: string, scoringPackage?: string): string[] {
  const files = readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name).slice(folder.length + 1).replaceAll("\\", "/"));
  const secrets = scoringPackage && existsSync(scoringPackage) ? fingerprints(scoringPackage) : [];
  return files.flatMap((name) => {
    const problems = ALLOWED.some((pattern) => pattern.test(name)) ? [] : ["this kind of file isn't allowed"];
    const bytes = readFileSync(join(folder, name));
    if (/\.(html|js|css|json|svg)$/.test(name)) {
      const text = bytes.toString("utf8");
      for (const [what, pattern] of PRIVATE) if (pattern.test(text)) problems.push(`holds ${what}`);
    }
    const found = secrets.find(({ piece }) => bytes.includes(piece));
    if (found) problems.push(`holds part of ${found.file}`);
    return problems.map((problem) => `${name}: ${problem}`);
  });
}

export function checkStatic(folder: string, scoringPackage?: string): void {
  const problems = privateContent(folder, scoringPackage);
  if (problems.length > 0) throw new Error(`The public files can't be published:\n${problems.join("\n")}`);
  console.log(`Checked ${folder}: no private content${scoringPackage && existsSync(scoringPackage) ? ", compared with the scoring package" : ""}`);
}
