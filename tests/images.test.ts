import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { audit, auditHtml, fixesForPage, validateImage } from "../src/index.js";
import { localFileForHttpUrl, resolveReference } from "../src/util/url.js";
import { cleanupTempDirs, GOOD_PNG, makeTempDir, SAMPLE_SVG, SQUARE_PNG, TINY_PNG } from "./helpers.js";

afterEach(cleanupTempDirs);

describe("local-first image resolution", () => {
  it("maps production https URLs to files under baseDir by pathname", async () => {
    const dir = await makeTempDir("shipcard-local-");
    await fs.mkdir(path.join(dir, "img"), { recursive: true });
    await fs.writeFile(path.join(dir, "img", "og.png"), TINY_PNG);

    const mapped = localFileForHttpUrl("https://example.com/img/og.png", dir);
    expect(mapped).toBe(path.join(dir, "img", "og.png"));

    const resolved = resolveReference("https://example.com/img/og.png", { baseDir: dir });
    expect(resolved.external).toBe(false);
    expect(resolved.resolved).toBe(path.join(dir, "img", "og.png"));
  });

  it("strips query strings and hashes on local relative image paths", async () => {
    const dir = await makeTempDir("shipcard-query-");
    await fs.writeFile(path.join(dir, "og.png"), TINY_PNG);
    const resolved = resolveReference("/og.png?v=42#top", { baseDir: dir });
    expect(resolved.external).toBe(false);
    expect(resolved.resolved).toBe(path.join(dir, "og.png"));
  });

  it("blocks path traversal outside baseDir", async () => {
    const parent = await makeTempDir("shipcard-trav-");
    const sub = path.join(parent, "site");
    await fs.mkdir(sub, { recursive: true });
    await fs.writeFile(path.join(parent, "secret.png"), TINY_PNG);

    expect(localFileForHttpUrl("https://example.com/../../secret.png", sub)).toBeNull();
    const resolved = resolveReference("/../secret.png", { baseDir: sub });
    expect(resolved.localPath).toBeUndefined();
  });

  it("validates absolute production image URLs against local files", async () => {
    const dir = await makeTempDir("shipcard-abs-");
    await fs.mkdir(path.join(dir, "assets"), { recursive: true });
    await fs.writeFile(path.join(dir, "assets", "card.png"), TINY_PNG);
    await fs.writeFile(
      path.join(dir, "index.html"),
      `<!doctype html><html><head>
        <title>Hi</title>
        <meta property="og:title" content="Hi" />
        <meta property="og:description" content="There" />
        <meta property="og:image" content="https://cdn.example.com/assets/card.png" />
        <meta property="og:image:width" content="1200" />
        <meta property="og:image:height" content="630" />
        <meta name="twitter:card" content="summary_large_image" />
        <link rel="canonical" href="https://example.com/" />
      </head></html>`,
    );

    const report = await audit(dir);
    const page = report.pages[0];
    expect(page.image?.found).toBe(true);
    expect(page.image?.external).toBe(false);
    expect(page.image?.width).toBe(1);
    expect(page.image?.height).toBe(1);
    expect(page.warnings.some((w) => w.code === "og-image-local-map")).toBe(true);
    const mismatch = page.warnings.find((w) => w.code === "og-image-dimensions-mismatch");
    expect(mismatch).toBeDefined();
    expect(mismatch?.message).toContain("upscale");
    expect(page.checks.find((c) => c.id === "image-readable")?.passed).toBe(true);
  });

  it("flags SVG og:image as unsupported by social platforms", async () => {
    const dir = await makeTempDir("shipcard-svg-");
    await fs.writeFile(path.join(dir, "card.svg"), SAMPLE_SVG);
    await fs.writeFile(
      path.join(dir, "index.html"),
      `<!doctype html><html><head>
        <title>Hi</title>
        <meta property="og:title" content="Hi" />
        <meta property="og:description" content="There" />
        <meta property="og:image" content="./card.svg" />
        <meta name="twitter:card" content="summary_large_image" />
        <link rel="canonical" href="https://example.com/" />
      </head></html>`,
    );

    const report = await audit(dir);
    const page = report.pages[0];
    expect(page.warnings.some((w) => w.code === "og-image-svg")).toBe(true);
    expect(page.checks.find((c) => c.id === "image-readable")?.passed).toBe(false);
  });

  it("validates distinct twitter:image as well as og:image", async () => {
    const dir = await makeTempDir("shipcard-tw-");
    await fs.writeFile(path.join(dir, "og.png"), TINY_PNG);
    await fs.writeFile(
      path.join(dir, "index.html"),
      `<!doctype html><html><head>
        <title>Hi</title>
        <meta property="og:title" content="Hi" />
        <meta property="og:description" content="There" />
        <meta property="og:image" content="./og.png" />
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:image" content="./missing-twitter.png" />
        <link rel="canonical" href="https://example.com/" />
      </head></html>`,
    );

    const report = await audit(dir);
    const page = report.pages[0];
    expect(page.images?.length).toBe(2);
    expect(page.image?.found).toBe(true);
    expect(
      page.warnings.some((w) => w.message.includes("twitter:image") && w.code === "og-image-not-found"),
    ).toBe(true);

    // X picks twitter:image (which is missing), so X must NOT inherit og:image's found probe
    const x = page.platforms.find((p) => p.platform === "x");
    expect(x?.image.source).toBe("twitter:image");
    expect(x?.image.meetsMinimum).toBe(false);
  });
});

describe("offline still maps local path matches", () => {
  it("reads production URL from disk under --offline", async () => {
    const dir = await makeTempDir("shipcard-off-");
    await fs.mkdir(path.join(dir, "img"), { recursive: true });
    await fs.writeFile(path.join(dir, "img", "og.png"), TINY_PNG);
    await fs.writeFile(
      path.join(dir, "index.html"),
      `<html><head>
        <title>T</title>
        <meta property="og:title" content="T"/>
        <meta property="og:description" content="D"/>
        <meta property="og:image" content="https://cdn.example.com/img/og.png"/>
        <meta name="twitter:card" content="summary_large_image"/>
        <link rel="canonical" href="https://example.com/"/>
      </head></html>`,
    );

    const report = await audit(dir, { offline: true });
    expect(report.pages[0].image?.found).toBe(true);
    expect(report.pages[0].image?.external).toBe(false);
    expect(report.pages[0].warnings.some((w) => w.code === "og-image-local-map")).toBe(true);
    expect(report.pages[0].warnings.some((w) => w.code === "og-image-offline")).toBe(false);
  });
});

describe("external host messaging", () => {
  it("explains external hosts under --offline and does not fetch", async () => {
    const dir = await makeTempDir("shipcard-ext-");
    await fs.writeFile(
      path.join(dir, "index.html"),
      `<html><head>
        <title>T</title>
        <meta property="og:title" content="T"/>
        <meta property="og:description" content="D"/>
        <meta property="og:image" content="https://cdn.example.org/og.png"/>
        <meta name="twitter:card" content="summary_large_image"/>
        <link rel="canonical" href="https://example.com/"/>
      </head></html>`,
    );

    const report = await audit(dir, { offline: true });
    const codes = report.pages[0].warnings.map((w) => w.code);
    expect(codes).toContain("og-image-offline");
    expect(report.pages[0].warnings.some((w) => w.message.includes("cdn.example.org"))).toBe(true);
    expect(report.pages[0].warnings.some((w) => w.message.includes("no matching file"))).toBe(true);
    expect(report.pages[0].image?.found).toBe(false);
  });
});

describe("image aspect ratio and AVIF", () => {
  it("accepts 1200x630 without aspect ratio warning", async () => {
    const dir = await makeTempDir("shipcard-ar-ok-");
    await fs.writeFile(path.join(dir, "og.png"), GOOD_PNG);
    const img = await validateImage("./og.png", { baseDir: dir });
    expect(img.width).toBe(1200);
    expect(img.height).toBe(630);
    expect(img.warnings.some((w) => w.code === "og-image-aspect-ratio")).toBe(false);
  });

  it("warns on square 1200x1200 og:image but allows square twitter:image when twitter:card=summary", async () => {
    const dir = await makeTempDir("shipcard-ar-sq-");
    await fs.writeFile(path.join(dir, "og.png"), SQUARE_PNG);
    await fs.writeFile(path.join(dir, "tw.png"), SQUARE_PNG);
    const html = `<html><head>
      <title>T</title>
      <meta property="og:title" content="T" />
      <meta property="og:description" content="D" />
      <meta property="og:image" content="./og.png" />
      <meta name="twitter:card" content="summary" />
      <meta name="twitter:image" content="./tw.png" />
    </head></html>`;

    const page = await auditHtml(html, { source: "index.html", path: "/index.html", baseDir: dir });
    const ogImg = page.images?.find((i) => i.source === "./og.png");
    const twImg = page.images?.find((i) => i.source === "./tw.png");
    expect(ogImg?.warnings.some((w) => w.code === "og-image-aspect-ratio")).toBe(true);
    expect(twImg?.warnings.some((w) => w.code === "og-image-aspect-ratio")).toBe(false);
    expect(fixesForPage(page).some((f) => f.id === "fix-og-image-aspect-ratio")).toBe(true);
  });

  it("warns when image content-type is image/avif", async () => {
    const mockFetch = async () =>
      new Response(GOOD_PNG, {
        status: 200,
        headers: { "content-type": "image/avif" },
      });
    const img = await validateImage("https://example.com/card.avif", {
      fetchImpl: mockFetch as typeof fetch,
    });
    expect(img.warnings.some((w) => w.code === "og-image-avif")).toBe(true);
  });
});
