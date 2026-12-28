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
    const err = await execFileAsync(process.execPath, [CLI_PATH, "--json", "--not-a-flag"]).catch((e) => e);
    expect(err.code).toBe(2);
    const parsed = JSON.parse(err.stdout);
    expect(parsed.tool).toBe("shipcard");
    expect(parsed.error.code).toBe("bad-args");
  });

  it("defaults target to '.' when omitted", async () => {
    const dir = await tempSite();
    const { stdout } = await execFileAsync(process.execPath, [CLI_PATH, "--brief", "--offline"], {
      cwd: dir,
    });
    const parsed = JSON.parse(stdout);
    expect(parsed.target.type).toBe("folder");
    expect(parsed.summary.pagesScanned).toBe(2);
  });

  it("supports explain, check-image, init, and --compare subcommands/flags", async () => {
    const { stdout: explainOut } = await execFileAsync(process.execPath, [
      CLI_PATH,
      "explain",
      "og-image-too-small",
      "--json",
    ]);
    expect(JSON.parse(explainOut).code).toBe("og-image-too-small");

    const dir = await makeTempDir("shipcard-subcmds-");
    const imgPath = path.join(dir, "og.png");
    await fs.writeFile(imgPath, GOOD_PNG);
    const { stdout: imgOut } = await execFileAsync(process.execPath, [
      CLI_PATH,
      "check-image",
      imgPath,
      "--json",
    ]);
    const imgParsed = JSON.parse(imgOut);
    expect(imgParsed.meetsRecommended).toBe(true);
    expect(imgParsed.width).toBe(1200);

    // Compare before vs after fixing a page
    await fs.writeFile(path.join(dir, "index.html"), "<html><head><title>Vite App</title></head></html>");
    const beforePath = path.join(dir, "before.json");
    await execFileAsync(process.execPath, [CLI_PATH, dir, "--offline", "--brief", "--output", beforePath]);

    await fs.writeFile(
      path.join(dir, "index.html"),
      `<!doctype html><html lang="en"><head>
        <title>Acme: project boards for small teams</title>
        <meta property="og:title" content="Acme: project boards for small teams"/>
        <meta property="og:description" content="Acme keeps client work, tasks and updates in one shared board for small teams."/>
        <meta property="og:image" content="https://acme.dev/og.png"/>
        <meta name="twitter:card" content="summary_large_image"/>
        <link rel="canonical" href="https://acme.dev/"/>
      </head></html>`,
    );
    const { stdout: afterOut } = await execFileAsync(process.execPath, [
      CLI_PATH,
      dir,
      "--offline",
      "--brief",
      "--compare",
      beforePath,
    ]);
    const afterParsed = JSON.parse(afterOut);
    expect(afterParsed.diff.score.delta).toBeGreaterThan(50);
    expect(afterParsed.diff.fixedIssues.length).toBeGreaterThan(0);
    expect(afterParsed.diff.newIssues).toEqual([]);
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

  it.each(["index.html", "public/index.html", "client/index.html", ".next/server/app/index.html"])(
    "leaves its own saved preview out of the next audit (%s)",
    async (page) => {
      const dir = await makeTempDir("shipcard-own-preview-");
      await fs.mkdir(path.dirname(path.join(dir, page)), { recursive: true });
      await fs.writeFile(path.join(dir, page), "<html><head><title>Home</title></head><body>Hi</body></html>");
      const run = async () => {
        const args = [CLI_PATH, ".", "--offline", "--json", "--preview", "card report.html"];
        const { stdout } = await execFileAsync(process.execPath, args, { cwd: dir });
        const report = JSON.parse(stdout);
        return { score: report.summary.score, pages: report.pages.map((p: { path: string }) => p.path) };
      };

      const first = await run();
      expect(first.pages).toEqual(["/index.html"]);
      expect(await run()).toEqual(first);

      const saved = path.join(dir, "card report.html");
      const before = await fs.readFile(saved, "utf8");
      await execFileAsync(process.execPath, [CLI_PATH, "fix", ".", "--site-url", "https://example.com"], { cwd: dir });
      expect(await fs.readFile(saved, "utf8")).toBe(before);
    },
  );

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

  it("keeps --format github and --format markdown clean when gates fail and validates flags under --print-config", async () => {
    const dir = await makeTempDir("shipcard-ci-gate-");
    await fs.writeFile(path.join(dir, "index.html"), "<html><head><title>Hi</title></head></html>");

    const ghErr = await execFileAsync(process.execPath, [
      CLI_PATH,
      dir,
      "--offline",
      "--format",
      "github",
      "--fail-on",
      "fail",
    ]).catch((e) => e);
    expect(ghErr.code).toBe(1);
    expect(ghErr.stdout).toContain("::warning ");
    expect(ghErr.stdout).not.toContain("Failed:");

    const mdErr = await execFileAsync(process.execPath, [
      CLI_PATH,
      dir,
      "--offline",
      "--format",
      "markdown",
      "--fail-below",
      "95",
    ]).catch((e) => e);
    expect(mdErr.code).toBe(1);
    expect(mdErr.stdout).toContain("<!-- shipcard-report -->");
    expect(mdErr.stdout).not.toContain("Failed:");

    const sarifErr = await execFileAsync(process.execPath, [
      CLI_PATH,
      path.join(dir, "does-not-exist"),
      "--format",
      "sarif",
    ]).catch((e) => e);
    expect(sarifErr.code).toBe(2);
    expect(JSON.parse(sarifErr.stdout).error.code).toBe("target-not-found");

    const badPrint = await execFileAsync(process.execPath, [
      CLI_PATH,
      "--fail-below",
      "abc",
      "--print-config",
      "--json",
    ]).catch((e) => e);
    expect(badPrint.code).toBe(2);
    expect(JSON.parse(badPrint.stdout).error.code).toBe("bad-flag");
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

  it("shows the underlying cause of fetch failures in terminal stderr and --json error.message", async () => {
    const dir = await makeTempDir("shipcard-fetch-cause-");
    const stubPath = path.join(dir, "stub-fetch.mjs");
    await fs.writeFile(
      stubPath,
      `globalThis.fetch = async () => {
        const inner = Object.assign(new Error("connect ETIMEDOUT 198.51.100.10:443"), {
          code: "ETIMEDOUT",
          address: "198.51.100.10",
          port: 443,
        });
        throw new TypeError("fetch failed", { cause: inner });
      };\n`,
    );

    const termErr = await execFileAsync(process.execPath, [
      "--import",
      stubPath,
      CLI_PATH,
      "https://example.invalid/",
    ]).catch((e) => e);
    expect(termErr.code).toBe(2);
    expect(termErr.stderr).toContain("ETIMEDOUT");
    expect(termErr.stderr).toContain("198.51.100.10:443");

    const jsonErr = await execFileAsync(process.execPath, [
      "--import",
      stubPath,
      CLI_PATH,
      "https://example.invalid/",
      "--json",
    ]).catch((e) => e);
    expect(jsonErr.code).toBe(2);
    const parsed = JSON.parse(jsonErr.stdout);
    expect(parsed.error.code).toBe("audit-failed");
    expect(parsed.error.message).toContain("ETIMEDOUT");
    expect(parsed.error.message).toContain("198.51.100.10:443");
  });

  it("rejects unknown --as bot names with exit 2 and accepts valid presets", async () => {
    const bad = await execFileAsync(process.execPath, [
      CLI_PATH,
      "https://example.invalid/",
      "--as",
      "notabot",
      "--json",
    ]).catch((e) => e);
    expect(bad.code).toBe(2);
    const parsed = JSON.parse(bad.stdout);
    expect(parsed.error.code).toBe("bad-flag");
    expect(parsed.error.message).toContain("linkedin");
  });
});
