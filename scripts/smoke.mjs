// Installs the packed package the way `npx` does, in an empty folder, and runs the commands the README shows there.
// The tests run inside this repository, where every dependency is installed, so they cannot see a missing one.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const npm = (args, cwd) => execFileSync("npm", args, { cwd, encoding: "utf8", shell: process.platform === "win32" });
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "shipcard-smoke-"));

try {
  npm(["run", "build"]);
  npm(["pack", "--ignore-scripts", "--pack-destination", dir]);
  const filename = fs.readdirSync(dir).find((name) => name.endsWith(".tgz"));
  const tarball = path.join(dir, filename);
  const empty = path.join(dir, "empty");
  fs.mkdirSync(empty);
  const shipcard = (...args) => npm(["exec", "--yes", `--package=${tarball}`, "--", "shipcard", ...args], empty);

  shipcard("og-image", "--title", "Smoke", "--site", "example.com", "--output", "og.png");
  const png = fs.readFileSync(path.join(empty, "og.png"));
  if (png.toString("latin1", 1, 4) !== "PNG") throw new Error("og-image did not write a PNG.");

  fs.writeFileSync(path.join(empty, "index.html"), "<!doctype html><title>Smoke</title>");
  const report = JSON.parse(shipcard(".", "--offline", "--json"));
  if (report.pages.length !== 1) throw new Error(`Expected 1 page, got ${report.pages.length}.`);

  console.log(`Smoke test passed: ${filename} runs on its own (Node ${process.version}).`);
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
