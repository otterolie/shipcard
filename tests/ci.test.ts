import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { setTimeout } from "node:timers/promises";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  audit,
  evaluateBaseline,
  handleMcpMessage,
  renderGithubAnnotations,
  renderPrComment,
  renderSarif,
} from "../src/index.js";
import { cleanupTempDirs, CLI_PATH, execFileAsync, GOOD_PNG, makeTempDir } from "./helpers.js";

afterEach(cleanupTempDirs);

const pageWithWarning = `<!doctype html><html lang="en"><head>
  <title>Legacy Page | Example</title>
  <meta property="og:title" content="Legacy Page | Example" />
  <meta property="og:description" content="A legacy page with an image that is fine but missing twitter:card." />
  <meta property="og:image" content="https://example.com/og.png" />
  <link rel="canonical" href="https://example.com/legacy" />
</head><body></body></html>`;

const cleanPage = `<!doctype html><html lang="en"><head>
  <title>Clean Page | Example</title>
  <meta property="og:title" content="Clean Page | Example" />
  <meta property="og:description" content="A clean page with every Open Graph and Twitter card tag set properly." />
  <meta property="og:image" content="https://example.com/og.png" />
  <meta name="twitter:card" content="summary_large_image" />
  <link rel="canonical" href="https://example.com/legacy" />
</head><body></body></html>`;

describe("baselines (--baseline / --update-baseline)", () => {
  it("fails CI when a broken page is added, stays quiet on legacy warnings, and prints progress when an old issue is fixed", async () => {
    const dir = await makeTempDir("shipcard-baseline-");
    const baselinePath = path.join(dir, "shipcard-baseline.json");
    await fs.writeFile(path.join(dir, "og.png"), GOOD_PNG);
    await fs.writeFile(path.join(dir, "index.html"), pageWithWarning);

    // 1. Write initial baseline containing the legacy warning (missing-twitter-card)
    const { stdout: initOut } = await execFileAsync(process.execPath, [
      CLI_PATH,
      dir,
      "--offline",
      "--baseline",
      baselinePath,
      "--update-baseline",
    ]);
    expect(initOut).toContain("Baseline updated");

    // 2. Unchanged repo passes baseline check despite legacy warning
    const { stdout: steadyOut } = await execFileAsync(process.execPath, [
      CLI_PATH,
      dir,
      "--offline",
      "--baseline",
      baselinePath,
    ]);
    expect(steadyOut).toContain("Baseline passed");

    // 3. Adding one broken page fails CI with exit code 1
    await fs.writeFile(path.join(dir, "new-broken.html"), "<html><head><title>Vite App</title></head></html>");
    const regressed = await execFileAsync(process.execPath, [
      CLI_PATH,
      dir,
      "--offline",
      "--baseline",
      baselinePath,
    ]).catch((e) => e);
    expect(regressed.code).toBe(1);
    expect(regressed.stdout).toContain("Baseline failed");
    expect(regressed.stdout).toContain("new-broken.html");

    // MCP audit_site with baselinePath reports the same regression
    const mcpResp = await handleMcpMessage({
      jsonrpc: "2.0",
      id: 42,
      method: "tools/call",
      params: { name: "audit_site", arguments: { target: dir, offline: true, baselinePath } },
    });
    const mcpPayload = JSON.parse(
      (mcpResp?.result as { content: Array<{ text: string }> }).content[0].text,
    );
    expect(mcpPayload.baseline.passed).toBe(false);
    expect(mcpPayload.baseline.diff.newIssues.length).toBeGreaterThan(0);

    // 4. Removing the broken page and fixing the old issue passes and prints progress
    await fs.rm(path.join(dir, "new-broken.html"));
    await fs.writeFile(path.join(dir, "index.html"), cleanPage);
    const { stdout: fixedOut } = await execFileAsync(process.execPath, [
      CLI_PATH,
      dir,
      "--offline",
      "--baseline",
      baselinePath,
    ]);
    expect(fixedOut).toContain("Baseline passed");
    expect(fixedOut).toContain("fixed, 0 new");
  });

  it("exits 2 with a helpful hint when --baseline file does not exist", async () => {
    const dir = await makeTempDir("shipcard-baseline-missing-");
    await fs.writeFile(path.join(dir, "index.html"), cleanPage);
    await fs.writeFile(path.join(dir, "og.png"), GOOD_PNG);

    const err = await execFileAsync(process.execPath, [
      CLI_PATH,
      dir,
      "--offline",
      "--baseline",
      path.join(dir, "missing.json"),
      "--json",
    ]).catch((e) => e);
    expect(err.code).toBe(2);
    const parsed = JSON.parse(err.stdout);
    expect(parsed.error.code).toBe("bad-flag");
    expect(parsed.error.hint).toContain("--update-baseline");
  });
});

describe("CI output formats (--format sarif | github | markdown) and compact --output", () => {
  it("renders valid SARIF 2.1.0, GitHub Actions annotations, and Markdown PR comments mapped to framework source files", async () => {
    const root = await makeTempDir("shipcard-ci-fw-");
    await fs.mkdir(path.join(root, "src", "layouts"), { recursive: true });
    await fs.mkdir(path.join(root, "src", "pages"), { recursive: true });
    await fs.mkdir(path.join(root, "dist"), { recursive: true });
    await fs.writeFile(path.join(root, "astro.config.mjs"), `export default { site: "https://example.com" };`);
    await fs.writeFile(path.join(root, "src", "layouts", "Layout.astro"), "<html><head></head></html>");
    await fs.writeFile(path.join(root, "src", "pages", "index.astro"), "<Layout />");
    await fs.writeFile(path.join(root, "dist", "og.png"), GOOD_PNG);
    await fs.writeFile(path.join(root, "dist", "index.html"), pageWithWarning);

    const report = await audit(path.join(root, "dist"), { offline: true });

    // SARIF 2.1.0
    const sarif = renderSarif(report);
    expect(sarif.version).toBe("2.1.0");
    expect(sarif.runs[0].tool.driver.name).toBe("shipcard");
    expect(sarif.runs[0].results.some((r) => r.ruleId === "missing-twitter-card")).toBe(true);
    expect(
      sarif.runs[0].results.find((r) => r.ruleId === "missing-twitter-card")?.locations[0].physicalLocation
        .artifactLocation.uri,
    ).toBe("src/pages/index.astro");

    // GitHub annotations
    const gh = renderGithubAnnotations(report);
    expect(gh).toContain("::warning file=src/pages/index.astro,title=shipcard%3A missing-twitter-card::");
    expect(gh).not.toContain("jsonld-missing"); // info omitted from annotations

    // Markdown PR comment
    const baseline = evaluateBaseline(report, report);
    const md = renderPrComment(report, {
      baseline,
      previewUrl: "https://github.com/otterolie/shipcard/actions/runs/1",
    });
    expect(md).toContain("<!-- shipcard-report -->");
    expect(md).toContain("shipcard:");
    expect(md).toContain("Baseline passed");
    expect(md).toContain("![og:image preview](https://example.com/og.png)");
    expect(md).toContain("View interactive platform previews");
    expect(md).toContain('Checked by <a href="https://shipcard.blendlines.com/">shipcard</a>');

    // CLI --format sarif / github / markdown
    const { stdout: sarifCli } = await execFileAsync(process.execPath, [
      CLI_PATH,
      path.join(root, "dist"),
      "--offline",
      "--format",
      "sarif",
    ]);
    expect(JSON.parse(sarifCli).version).toBe("2.1.0");

    const { stdout: ghCli } = await execFileAsync(process.execPath, [
      CLI_PATH,
      path.join(root, "dist"),
      "--offline",
      "--format",
      "github",
    ]);
    expect(ghCli).toContain("::warning file=src/pages/index.astro");

    const { stdout: mdCli } = await execFileAsync(process.execPath, [
      CLI_PATH,
      path.join(root, "dist"),
      "--offline",
      "--format",
      "markdown",
    ]);
    expect(mdCli).toContain("<!-- shipcard-report -->");

    // --output writes full report to disk and prints only a compact summary to stdout
    const outPath = path.join(root, "report.json");
    const { stdout: compactStdout } = await execFileAsync(process.execPath, [
      CLI_PATH,
      path.join(root, "dist"),
      "--offline",
      "--brief",
      "--output",
      outPath,
    ]);
    const compact = JSON.parse(compactStdout);
    expect(compact.output).toBe(outPath);
    expect(compact.pages).toBeUndefined();
    const written = JSON.parse(await fs.readFile(outPath, "utf8"));
    expect(written.pages).toHaveLength(1);
    expect(written.actions.length).toBeGreaterThan(0);

    // --write emits multiple formats from a single audit pass
    const multiMd = path.join(root, "multi/report.md");
    const multiSarif = path.join(root, "multi/shipcard.sarif");
    const multiGh = path.join(root, "multi/annotations.txt");
    const multiJson = path.join(root, "multi/report.json");
    await execFileAsync(process.execPath, [
      CLI_PATH,
      path.join(root, "dist"),
      "--offline",
      "--format",
      "json",
      "--output",
      multiJson,
      "--write",
      `markdown:${multiMd}`,
      "--write",
      `sarif:${multiSarif}`,
      "--write",
      `github:${multiGh}`,
    ]);
    expect(await fs.readFile(multiMd, "utf8")).toContain("<!-- shipcard-report -->");
    expect(JSON.parse(await fs.readFile(multiSarif, "utf8")).version).toBe("2.1.0");
    expect(await fs.readFile(multiGh, "utf8")).toContain("::warning file=src/pages/index.astro");
    expect(JSON.parse(await fs.readFile(multiJson, "utf8")).pages).toHaveLength(1);
  });
});

describe("file paths in a monorepo", () => {
  it.each([
    ["the repository root", ".", "./apps/web/dist"],
    ["the site folder", "apps/web", "./dist"],
  ])("are relative to the repository when run from %s", async (_label, cwd, target) => {
    const repo = await fs.realpath(await makeTempDir("shipcard-mono-"));
    const site = path.join(repo, "apps/web");
    await fs.mkdir(path.join(site, "dist"), { recursive: true });
    await fs.mkdir(path.join(site, "src/pages"), { recursive: true });
    await fs.writeFile(path.join(site, "astro.config.mjs"), "export default {};");
    await fs.writeFile(path.join(site, "src/pages/index.astro"), "<html></html>");
    await fs.writeFile(path.join(site, "dist/index.html"), "<html><head><title>Vite App</title></head></html>");

    const run = (format: string) =>
      execFileAsync(process.execPath, [CLI_PATH, target, "--offline", "--format", format], {
        cwd: path.join(repo, cwd),
        env: { ...process.env, GITHUB_WORKSPACE: repo },
      });
    const { stdout } = await run("github");
    expect(stdout).toContain("file=apps/web/src/pages/index.astro,");
    expect(stdout).toContain("file=apps/web/public/sitemap.xml,");
    expect(stdout).not.toMatch(/file=(src|public)\//);

    const sarif = JSON.parse((await run("sarif")).stdout);
    const uris = sarif.runs[0].results.map(
      (r: { locations: Array<{ physicalLocation: { artifactLocation: { uri: string } } }> }) =>
        r.locations[0].physicalLocation.artifactLocation.uri,
    );
    expect(uris.every((u: string) => u.startsWith("apps/web/"))).toBe(true);
  });
});

describe("--watch with --write", () => {
  it("does not start again because of the report it just wrote", async () => {
    const root = await makeTempDir("shipcard-watch-");
    await fs.writeFile(path.join(root, "index.html"), "<html><head><title>Watched page</title></head></html>");
    const report = path.join(root, "report.json");
    const child = spawn(process.execPath, [CLI_PATH, root, "--offline", "--watch", "--write", `json:${report}`]);
    let log = "";
    child.stderr.on("data", (chunk) => (log += chunk));
    try {
      await vi.waitFor(() => expect(log).toContain("Watching"), { timeout: 10_000 });
      await setTimeout(300); // let the events of the first run pass
      log = "";
      await fs.writeFile(path.join(root, "index.html"), "<html><head><title>Changed page</title></head></html>");
      await vi.waitFor(() => expect(log).toContain("Re-running"), { timeout: 5_000 });
      await setTimeout(1_200);
      expect(log.match(/Re-running/g)).toHaveLength(1);
      expect(await fs.readFile(report, "utf8")).toContain("Changed page");
    } finally {
      child.kill();
    }
  });
});
