import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { inspect } from "node:util";
import { afterEach, describe, expect, it, vi } from "vitest";
import shipcardAstro, { ShipcardGateError } from "../src/integrations/astro.js";
import shipcardNext from "../src/integrations/next.js";
import shipcardVite from "../src/integrations/vite.js";
import type { AuditReport } from "../src/types.js";
import { cleanupTempDirs, GOOD_PNG, makeTempDir } from "./helpers.js";

afterEach(cleanupTempDirs);

const PASSING_HTML = `<!doctype html><html lang="en"><head>
  <title>Acme — Fast Widgets for Teams</title>
  <meta property="og:title" content="Acme — Fast Widgets for Teams" />
  <meta property="og:description" content="Acme helps small engineering teams ship faster with zero-config builds and automated checks." />
  <meta property="og:image" content="https://acme.dev/og.png" />
  <meta property="og:image:alt" content="Acme dashboard preview" />
  <meta name="twitter:card" content="summary_large_image" />
  <link rel="canonical" href="https://acme.dev/" />
</head><body></body></html>`;

const FAILING_HTML = `<!doctype html><html><head><title>Vite App</title></head><body></body></html>`;

describe("Astro integration (@otterolie/shipcard/astro)", () => {
  it("audits the Astro build directory, inherits config.site, and fails the build when a gate fails", async () => {
    const root = await makeTempDir("shipcard-astro-");
    const dist = path.join(root, "dist");
    await fs.mkdir(dist, { recursive: true });
    await fs.writeFile(path.join(dist, "index.html"), FAILING_HTML);
    await fs.writeFile(
      path.join(root, "shipcard.config.json"),
      JSON.stringify({ failOn: "fail", offline: true }),
    );

    const integration = shipcardAstro({ silent: true });
    integration.hooks["astro:config:done"]({
      config: { root: pathToFileURL(root), site: "https://acme.dev" },
    });

    await expect(
      integration.hooks["astro:build:done"]({ dir: pathToFileURL(dist) }),
    ).rejects.toBeInstanceOf(ShipcardGateError);

    // Fix the built HTML + OG image and confirm the build passes and writes a preview
    await fs.writeFile(path.join(dist, "og.png"), GOOD_PNG);
    await fs.writeFile(path.join(dist, "index.html"), PASSING_HTML);

    let captured: AuditReport | null = null;
    const passing = shipcardAstro({
      silent: true,
      preview: "preview.html",
      onReport(report) {
        captured = report;
      },
    });
    passing.hooks["astro:config:done"]({
      config: { root: pathToFileURL(root), site: "https://acme.dev" },
    });
    await passing.hooks["astro:build:done"]({ dir: pathToFileURL(dist) });

    expect(captured).not.toBeNull();
    expect(captured!.summary.score).toBe(100);
    expect(captured!.pages[0].image?.found).toBe(true);
    const previewHtml = await fs.readFile(path.join(root, "preview.html"), "utf8");
    expect(previewHtml).toContain("Acme — Fast Widgets for Teams");
  });
});

describe("Vite plugin (@otterolie/shipcard/vite)", () => {
  it("audits dist/ on closeBundle, skips SSR bundles, and enforces failBelow", async () => {
    const root = await makeTempDir("shipcard-vite-");
    const dist = path.join(root, "dist");
    await fs.mkdir(dist, { recursive: true });
    await fs.writeFile(path.join(dist, "index.html"), FAILING_HTML);

    // SSR build passes should be skipped without throwing
    const ssrPlugin = shipcardVite({ failOn: "fail", silent: true });
    ssrPlugin.configResolved({ root, build: { outDir: "dist", ssr: true } });
    await expect(ssrPlugin.closeBundle()).resolves.toBeUndefined();

    // Client build should fail on failBelow
    const failingPlugin = shipcardVite({ failBelow: 90, silent: true });
    failingPlugin.configResolved({ root, build: { outDir: "dist" } });
    await expect(failingPlugin.closeBundle()).rejects.toThrow(/below failBelow 90/);

    // Disabled plugin skips completely
    const disabled = shipcardVite({ enabled: false, failOn: "fail", silent: true });
    disabled.configResolved({ root, build: { outDir: "dist" } });
    await expect(disabled.closeBundle()).resolves.toBeUndefined();

    // Passing build succeeds and invokes onReport
    await fs.writeFile(path.join(dist, "og.png"), GOOD_PNG);
    await fs.writeFile(path.join(dist, "index.html"), PASSING_HTML);
    let score = 0;
    const passingPlugin = shipcardVite({
      failOn: "fail",
      siteUrl: "https://acme.dev",
      silent: true,
      onReport(report) {
        score = report.summary.score;
      },
    });
    passingPlugin.configResolved({ root, build: { outDir: "dist" } });
    await passingPlugin.closeBundle();
    expect(score).toBe(100);
  });
});

describe("Next.js post-build helper (@otterolie/shipcard/next)", () => {
  it("audits ./out or .next/server/app automatically and enforces gates", async () => {
    const root = await makeTempDir("shipcard-next-");
    const appDir = path.join(root, ".next", "server", "app");
    await fs.mkdir(appDir, { recursive: true });
    await fs.writeFile(path.join(root, "package.json"), JSON.stringify({ dependencies: { next: "16" } }));
    await fs.writeFile(path.join(appDir, "index.html"), PASSING_HTML);
    await fs.writeFile(path.join(appDir, "_global-error.html"), FAILING_HTML);
    await fs.mkdir(path.join(root, ".next", "server", "pages"));
    await fs.writeFile(path.join(root, ".next", "server", "pages", "500.html"), FAILING_HTML);
    const healthy = await shipcardNext({ rootDir: root, failOn: "fail", silent: true });
    expect(healthy!.report.pages.map((p) => p.path)).toEqual(["/index.html"]);

    await fs.writeFile(path.join(appDir, "index.html"), FAILING_HTML);
    const error = await shipcardNext({ rootDir: root, failOn: "fail", silent: true }).catch((err) => err);
    expect(error).toBeInstanceOf(ShipcardGateError);
    expect(error.report.pages).toHaveLength(1);
    // Node prints this for an uncaught error, so it must not hold the whole report.
    expect(inspect(error)).not.toContain("platforms");

    const outDir = path.join(root, "out");
    await fs.mkdir(outDir, { recursive: true });
    await fs.writeFile(path.join(outDir, "og.png"), GOOD_PNG);
    await fs.writeFile(path.join(outDir, "index.html"), PASSING_HTML);

    const outcome = await shipcardNext({ rootDir: root, failOn: "fail", silent: true });
    expect(outcome).not.toBeNull();
    expect(outcome!.report.summary.score).toBe(100);
  });

  it("says that nothing was checked when there are no prerendered pages", async () => {
    const root = await makeTempDir("shipcard-next-ssr-");
    await fs.mkdir(path.join(root, ".next"));
    const write = vi.spyOn(process.stderr, "write").mockReturnValue(true);
    try {
      expect(await shipcardNext({ rootDir: root, failOn: "fail" })).toBeNull();
      expect(write.mock.calls.join("")).toContain("nothing was checked");
    } finally {
      write.mockRestore();
    }
  });
});
