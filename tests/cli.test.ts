import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { audit, renderTerminal } from "../src/index.js";
import { cleanupTempDirs, CLI_PATH, execFileAsync, GOOD_PNG, makeTempDir, minimalHtml, tempSite } from "./helpers.js";

afterEach(cleanupTempDirs);

describe("CLI", () => {

  it("handles --preview before target without consuming target as preview filename", async () => {
    const dir = await tempSite();
    const cwd = await makeTempDir("shipcard-cli-cwd-");
    const { stdout } = await execFileAsync(process.execPath, [CLI_PATH, "--preview", "--offline", dir], {
      cwd,
    });
    expect(stdout).toContain("Preview written to shipcard-preview.html");
    const previewStat = await fs.stat(path.join(cwd, "shipcard-preview.html"));
    expect(previewStat.isFile()).toBe(true);
  });

  it("emits JSON error object when --json is passed with invalid args", async () => {
    const err = await execFileAsync(process.execPath, [CLI_PATH, "--json"]).catch((e) => e);
    expect(err.code).toBe(2);
    const parsed = JSON.parse(err.stdout);
    expect(parsed.tool).toBe("shipcard");
    expect(parsed.error.code).toBe("bad-args");
  });
});

describe("CLI flags", () => {
  it("hides passing pages when failuresOnly is true", async () => {
    const dir = await makeTempDir("shipcard-fo-");
    await fs.writeFile(path.join(dir, "og.png"), GOOD_PNG);
    await fs.writeFile(
      path.join(dir, "good.html"),
      `<html><head>
        <title>Good</title>
        <meta name="description" content="Good desc" />
        <meta property="og:title" content="Good" />
        <meta property="og:description" content="Good desc" />
        <meta property="og:image" content="https://example.com/og.png" />
        <meta name="twitter:card" content="summary_large_image" />
        <link rel="canonical" href="https://example.com/good" />
      </head></html>`,
    );
    await fs.writeFile(path.join(dir, "bad.html"), `<html><head><title>Bad</title></head></html>`);

    const report = await audit(dir, { offline: true });
    const out = renderTerminal(report, { color: false, failuresOnly: true });
    expect(out).toContain("/bad.html");
    expect(out).not.toMatch(/✓ \/good\.html/);
    expect(out).toContain("1 passing page(s) hidden (--failures-only).");
  });

  it("supports --ignore and --failures-only via CLI", async () => {

    const dir = await makeTempDir("shipcard-cli-v03-");
    await fs.writeFile(path.join(dir, "og.png"), GOOD_PNG);
    await fs.writeFile(
      path.join(dir, "index.html"),
      `<html><head>
        <title>Home</title>
        <meta name="description" content="Desc" />
        <meta property="og:title" content="Home" />
        <meta property="og:description" content="Desc" />
        <meta property="og:image" content="https://example.com/og.png" />
        <meta name="twitter:card" content="summary_large_image" />
        <link rel="canonical" href="https://example.com/" />
      </head></html>`,
    );
    await fs.writeFile(path.join(dir, "404.html"), `<html><head><title>404</title></head></html>`);

    const { stdout } = await execFileAsync(process.execPath, [
      CLI_PATH,
      dir,
      "--offline",
      "--ignore",
      "404.html",
      "--failures-only",
    ]);
    expect(stdout).toContain("All 1 pages passed.");
    expect(stdout).toContain("1 skipped");
  });

  it("tracks minScore and exits 1 with --fail-on fail even when mean score is high", async () => {

    const dir = await makeTempDir("shipcard-fail-on-");
    await fs.writeFile(path.join(dir, "og.png"), GOOD_PNG);
    for (let i = 0; i < 5; i++) {
      await fs.writeFile(
        path.join(dir, `ok-${i}.html`),
        `<html><head>
          <title>Page ${i}</title>
          <meta name="description" content="Desc ${i}" />
          <meta property="og:title" content="Page ${i}" />
          <meta property="og:description" content="Desc ${i}" />
          <meta property="og:image" content="https://example.com/og.png" />
          <meta name="twitter:card" content="summary_large_image" />
          <link rel="canonical" href="https://example.com/ok-${i}" />
        </head></html>`,
      );
    }
    await fs.writeFile(path.join(dir, "broken.html"), `<html><head></head></html>`);

    const report = await audit(dir, { offline: true });
    expect(report.summary.score).toBeGreaterThanOrEqual(80);
    expect(report.summary.minScore).toBeLessThan(20);

    const err = await execFileAsync(process.execPath, [
      CLI_PATH,
      dir,
      "--offline",
      "--fail-on",
      "fail",
    ]).catch((e) => e);
    expect(err.code).toBe(1);
    expect(err.stdout).toContain("--fail-on fail");
  });
});

describe("CLI output on a pipe", () => {
  it("prints JSON larger than 64 KB in full", async () => {
    const dir = await makeTempDir("shipcard-big-");
    for (let i = 0; i < 12; i++) {
      await fs.writeFile(path.join(dir, `page${i}.html`), minimalHtml.replace("Hello from Example", `Page ${i} of Example`));
    }
    // execFile reads stdout through a pipe, which is where output used to be cut off.
    const { stdout } = await execFileAsync(process.execPath, [CLI_PATH, dir, "--json", "--offline"], {
      maxBuffer: 64 * 1024 * 1024,
    });
    expect(stdout.length).toBeGreaterThan(64 * 1024);
    expect(JSON.parse(stdout).summary.pagesScanned).toBe(12);
  });
});
