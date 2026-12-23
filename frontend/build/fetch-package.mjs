/**
 * Downloads the scoring package from the private model repository, at the commit named in scoring/model-version.json.
 * Needs MODEL_REPO_TOKEN, a read-only token for that repository. Does nothing if the package is already there.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

export async function fetchPackage(folder) {
  if (existsSync(join(folder, "meta.json"))) return console.log(`Using the scoring package in ${folder}`);
  const token = process.env.MODEL_REPO_TOKEN;
  if (!token) throw new Error("MODEL_REPO_TOKEN isn't set, so the private scoring package can't be downloaded");
  const { repository, commit } = JSON.parse(readFileSync("scoring/model-version.json", "utf8"));
  const response = await fetch(`https://api.github.com/repos/${repository}/tarball/${commit}`, {
    headers: { authorization: `Bearer ${token}`, "user-agent": "scoring-package-download" },
  });
  if (!response.ok) throw new Error(`The scoring package couldn't be downloaded: error ${response.status}`);
  mkdirSync(folder, { recursive: true });
  const archive = join(folder, "package.tar.gz");
  writeFileSync(archive, Buffer.from(await response.arrayBuffer()));
  const unpacked = spawnSync("tar", ["-xzf", "package.tar.gz", "--strip-components=1"], { cwd: folder, stdio: "inherit" });
  rmSync(archive);
  if (unpacked.status !== 0) throw new Error("The scoring package couldn't be unpacked");
  console.log(`Downloaded the scoring package at ${commit.slice(0, 7)}`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await fetchPackage(process.env.SCORING_PACKAGE ?? "../models/serving");
