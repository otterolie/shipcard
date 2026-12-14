import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { audit, extractMeta, platformPreviews, renderPreviewHtml, renderTerminal } from "../src/index.js";
import type { ImageAudit } from "../src/types.js";
import { cleanupTempDirs, makeTempDir, tempSite, TINY_PNG } from "./helpers.js";

afterEach(cleanupTempDirs);

describe("renderPreviewHtml", () => {
  it("embeds local images as data: URIs when embedLocalImages is true", async () => {
    const dir = await tempSite();
    const report = await audit(dir, { validateImages: true });
    const html = renderPreviewHtml(report, { embedLocalImages: true });
    expect(html).toMatch(/data:image\/png;base64,/);
  });

  it("uses each platform's own image probe (twitter:image on X vs og:image on Meta)", async () => {
    const dir = await makeTempDir("shipcard-preview-tw-");
    await fs.writeFile(path.join(dir, "og.png"), TINY_PNG);
    await fs.writeFile(path.join(dir, "tw.png"), TINY_PNG);
    await fs.writeFile(
      path.join(dir, "index.html"),
      `<!doctype html><html><head>
        <title>Hi</title>
        <meta property="og:title" content="Hi" />
        <meta property="og:image" content="./og.png" />
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:image" content="./tw.png" />
      </head></html>`,
    );
    const report = await audit(dir, { validateImages: true });
    const html = renderPreviewHtml(report);
    expect(html).toContain("og.png");
    expect(html).toContain("tw.png");
  });
});

describe("shared issue grouping", () => {
  it("groups identical issues across many pages", async () => {
    const dir = await makeTempDir("shipcard-group-");
    for (let i = 0; i < 5; i++) {
      await fs.writeFile(
        path.join(dir, `p${i}.html`),
        `<html><head>
          <title>P${i}</title>
          <meta property="og:title" content="P${i}"/>
          <meta property="og:image" content="https://cdn.example.com/missing.png"/>
        </head></html>`,
      );
    }

    const report = await audit(dir, { offline: true });
    const out = renderTerminal(report, { color: false });
    expect(out).toContain("Shared issues:");
    expect(out).toMatch(/5 pages:/);
    expect(out.match(/Shared issues:/g)?.length).toBe(1);
    expect(out).not.toContain("What to do:");
  });
});

describe("platform reasons inline", () => {
  it("includes a reason for warning platforms in terminal output", () => {
    const meta = extractMeta(`<html><head>
      <title>T</title>
      <meta property="og:title" content="T"/>
      <meta property="og:image" content="https://example.com/og.png"/>
    </head></html>`);
    const image: ImageAudit = {
      source: "https://example.com/og.png",
      resolvedSource: "https://example.com/og.png",
      found: true,
      external: true,
      contentType: "image/png",
      width: 100,
      height: 100,
      sizeBytes: 1000,
      format: "png",
      warnings: [],
    };
    const platforms = platformPreviews(meta, image);
    const report = {
      tool: "shipcard" as const,
      version: "0.2.0",
      createdAt: new Date().toISOString(),
      target: { type: "url" as const, input: "https://example.com" },
      summary: { score: 50, minScore: 50, coverage: 100, pagesScanned: 1, passed: 0, warnings: 0, failed: 1 },
      pages: [
        {
          path: "https://example.com",
          source: "https://example.com",
          score: 50,
          coverage: 100,
          status: "fail" as const,
          meta,
          image,
          checks: [],
          warnings: [],
          platforms,
        },
      ],
    };
    const out = renderTerminal(report, { color: false });
    expect(out).toContain("Platforms:");
    expect(out).toMatch(/LinkedIn.*- /);
  });

  it("collapses repeated path-prefix rows by default and expands them with verbose: true", () => {
    const makePage = (p: string) => ({
      path: p,
      source: p,
      score: 45,
      coverage: 100,
      status: "fail" as const,
      meta: extractMeta(`<html><head><title>Compare</title></head></html>`),
      image: null,
      checks: [],
      warnings: [{ severity: "error" as const, code: "missing-og-image", message: "og:image is missing." }],
      platforms: [],
    });

    const pages = [
      makePage("/index.html"),
      ...Array.from({ length: 120 }, (_, i) => makePage(`/compare/item-${i}.html`)),
    ];
    const report = {
      tool: "shipcard" as const,
      version: "0.7.0",
      createdAt: new Date().toISOString(),
      target: { type: "folder" as const, input: "./dist" },
      summary: { score: 45, minScore: 45, coverage: 100, pagesScanned: 121, passed: 0, warnings: 0, failed: 121 },
      pages,
    };

    const compact = renderTerminal(report, { color: false });
    expect(compact).toContain("/compare/* (120 pages)");
    expect(compact).toContain("missing-og-image");
    expect(compact.split("\n").length).toBeLessThan(35);

    const expanded = renderTerminal(report, { color: false, verbose: true });
    expect(expanded).not.toContain("/compare/* (120 pages)");
    expect(expanded).toContain("/compare/item-0.html");
    expect(expanded).toContain("/compare/item-119.html");
  });
});
