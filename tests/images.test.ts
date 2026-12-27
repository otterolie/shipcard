import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { audit, auditHtml, auditSitemap, auditUrl, fixesForPage, toJsonReport, validateImage } from "../src/index.js";
import { localFileForHttpUrl, resolveReference } from "../src/util/url.js";
import { cleanupTempDirs, fakePng, GOOD_PNG, makeTempDir, SAMPLE_SVG, SQUARE_PNG, TINY_PNG } from "./helpers.js";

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

  it("explains HTTP 403/404/5xx image failures without a 'not deployed' hint on URL audits and gives an unreachable fix", async () => {
    const html = `<!doctype html><html lang="en"><head>
      <title>Example: project boards for small teams</title>
      <meta property="og:title" content="Example: project boards for small teams" />
      <meta property="og:description" content="Example keeps client work, tasks and updates in one shared board for small teams." />
      <meta property="og:image" content="https://cdn.example.com/blocked.png" />
      <meta name="twitter:card" content="summary_large_image" />
      <link rel="canonical" href="https://example.com/" />
    </head></html>`;

    const mockFetch = async (input: string | URL) => {
      const url = String(input);
      if (url === "https://example.com/") {
        return new Response(html, { status: 200, headers: { "content-type": "text/html" } });
      }
      if (url === "https://cdn.example.com/blocked.png") {
        return new Response("Forbidden", { status: 403 });
      }
      if (url === "https://cdn.example.com/gone.png") {
        return new Response("Not Found", { status: 404 });
      }
      if (url === "https://cdn.example.com/err.png") {
        return new Response("Error", { status: 503 });
      }
      return new Response("Not Found", { status: 404 });
    };

    const report = await auditUrl("https://example.com/", {
      fetchImpl: mockFetch as typeof fetch,
      discovery: false,
    });
    const warning = report.pages[0].warnings.find((w) => w.code === "og-image-not-found");
    expect(warning?.message).toContain("HTTP 403");
    expect(warning?.message).toMatch(/CDN|WAF|hotlink/i);
    expect(warning?.message).not.toContain("not deployed");

    const fixes = fixesForPage(report.pages[0], report);
    const imgFix = fixes.find((f) => f.id === "fix-og-image-unreachable");
    expect(imgFix).toBeDefined();
    expect(imgFix?.label).toBe("Make the og:image URL return the image");
    expect(imgFix?.snippet).toBeUndefined();

    const notFound = await validateImage("https://cdn.example.com/gone.png", {
      fetchImpl: mockFetch as typeof fetch,
    });
    expect(notFound.warnings[0].message).toContain("no file");
    expect(notFound.warnings[0].message).not.toContain("not deployed");

    const serverErr = await validateImage("https://cdn.example.com/err.png", {
      fetchImpl: mockFetch as typeof fetch,
    });
    expect(serverErr.warnings[0].message).toContain("HTTP 503");
    expect(serverErr.warnings[0].message).toContain("server error");

    const dir = await makeTempDir("shipcard-not-deployed-");
    const folderImg = await validateImage("https://cdn.example.com/gone.png", {
      baseDir: dir,
      fetchImpl: mockFetch as typeof fetch,
    });
    expect(folderImg.warnings.some((w) => w.message.includes("not deployed yet"))).toBe(true);
  });

  it("keeps missing-og:image and unreachable-og:image actions separate in grouped JSON actions", async () => {
    const routes: Record<string, { status: number; body: string; contentType: string }> = {
      "https://example.com/sitemap.xml": {
        status: 200,
        contentType: "application/xml",
        body: `<urlset>
          <url><loc>https://example.com/no-tag</loc></url>
          <url><loc>https://example.com/forbidden</loc></url>
        </urlset>`,
      },
      "https://example.com/no-tag": {
        status: 200,
        contentType: "text/html",
        body: `<html><head>
          <title>Page without an og:image tag</title>
          <meta property="og:title" content="Page without an og:image tag" />
          <meta property="og:description" content="A page that does not declare an og:image tag at all yet." />
          <meta name="twitter:card" content="summary_large_image" />
          <link rel="canonical" href="https://example.com/no-tag" />
        </head></html>`,
      },
      "https://example.com/forbidden": {
        status: 200,
        contentType: "text/html",
        body: `<html><head>
          <title>Page with a 403 og:image URL</title>
          <meta property="og:title" content="Page with a 403 og:image URL" />
          <meta property="og:description" content="A page whose og:image URL exists in HTML but returns HTTP 403." />
          <meta property="og:image" content="https://cdn.example.com/blocked.png" />
          <meta name="twitter:card" content="summary_large_image" />
          <link rel="canonical" href="https://example.com/forbidden" />
        </head></html>`,
      },
      "https://cdn.example.com/blocked.png": {
        status: 403,
        contentType: "text/plain",
        body: "Forbidden",
      },
    };

    const mockFetch = async (input: string | URL) => {
      const entry = routes[String(input)];
      if (!entry) return new Response("Not Found", { status: 404 });
      return new Response(entry.body, {
        status: entry.status,
        headers: { "content-type": entry.contentType },
      });
    };

    const report = await auditSitemap("https://example.com/sitemap.xml", {
      fetchImpl: mockFetch as typeof fetch,
      discovery: false,
    });
    const json = toJsonReport(report);
    const addAction = json.actions.find((a) => a.id === "fix-og-image-combined");
    const unreachableAction = json.actions.find((a) => a.id === "fix-og-image-unreachable");

    expect(addAction?.pages).toEqual(["https://example.com/no-tag"]);
    expect(unreachableAction?.pages).toEqual(["https://example.com/forbidden"]);
    expect(unreachableAction?.label).toBe("Make the og:image URL return the image");
  });

  it("reports network failures on og:image as og-image-fetch-error naming the cause", async () => {
    const cause = new AggregateError([
      Object.assign(new Error("connect ETIMEDOUT 1.2.3.4:443"), { code: "ETIMEDOUT", address: "1.2.3.4", port: 443 }),
      Object.assign(new Error("connect ETIMEDOUT 2606:4700::1:443"), { code: "ETIMEDOUT", address: "2606:4700::1", port: 443 }),
    ]);
    const mockFetch = async () => {
      throw new TypeError("fetch failed", { cause });
    };

    const img = await validateImage("https://example.com/og.png", {
      fetchImpl: mockFetch as typeof fetch,
    });
    expect(img.warnings.some((w) => w.code === "og-image-not-found")).toBe(false);
    const fetchErr = img.warnings.find((w) => w.code === "og-image-fetch-error");
    expect(fetchErr).toBeDefined();
    expect(fetchErr?.message).toContain("ETIMEDOUT");
    expect(fetchErr?.message).toContain("1.2.3.4:443");
    expect(fetchErr?.message).toContain("2606:4700::1:443");
  });

  it("uses HTTP Range requests to decode multi-MB remote images without downloading the full body", async () => {
    const requests: Array<{ range: string | null }> = [];
    const totalBytes = 3 * 1024 * 1024; // 3 MB

    const mockFetch = async (_input: string | URL, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      const range = headers.get("range");
      requests.push({ range });
      if (range) {
        return new Response(GOOD_PNG, {
          status: 206,
          headers: {
            "content-type": "image/png",
            "content-range": `bytes 0-${GOOD_PNG.length - 1}/${totalBytes}`,
          },
        });
      }
      throw new Error("Should not fall back to full download when Range header suffices");
    };

    const img = await validateImage("https://cdn.example.com/huge.png", {
      fetchImpl: mockFetch as typeof fetch,
    });
    expect(requests).toHaveLength(1);
    expect(requests[0].range).toMatch(/^bytes=0-/);
    expect(img.found).toBe(true);
    expect(img.width).toBe(1200);
    expect(img.height).toBe(630);
    expect(img.sizeBytes).toBe(totalBytes);
  });

  it("falls back to a full fetch when a 206 Range probe cannot decode dimensions or server returns 416", async () => {
    let calls = 0;
    const mockFetch = async (_input: string | URL, init?: RequestInit) => {
      calls++;
      const range = new Headers(init?.headers).get("range");
      if (range) {
        return new Response("Range Not Satisfiable", { status: 416 });
      }
      return new Response(GOOD_PNG, {
        status: 200,
        headers: { "content-type": "image/png" },
      });
    };

    const img = await validateImage("https://cdn.example.com/fallback.png", {
      fetchImpl: mockFetch as typeof fetch,
    });
    expect(calls).toBe(2);
    expect(img.found).toBe(true);
    expect(img.width).toBe(1200);
    expect(img.height).toBe(630);
  });

  it("maps subpath --site-url image URLs (such as GitHub Pages) to local files in baseDir", async () => {
    const dir = await makeTempDir("shipcard-subpath-");
    await fs.writeFile(path.join(dir, "og.png"), GOOD_PNG);
    const img = await validateImage("https://otterolie.github.io/shipcard/og.png", {
      baseDir: dir,
      siteUrl: "https://otterolie.github.io/shipcard",
      offline: true,
    });
    expect(img.found).toBe(true);
    expect(img.external).toBe(false);
    expect(img.width).toBe(1200);
    expect(img.height).toBe(630);
  });
});

describe("large card height", () => {
  it.each([
    [628, false],
    [627, false],
    [626, true],
    [600, true],
  ])("1200x%i too small: %s", async (height, tooSmall) => {
    const dir = await makeTempDir("shipcard-height-");
    await fs.writeFile(path.join(dir, "og.png"), fakePng(1200, height));
    const image = await validateImage("/og.png", { baseDir: dir });
    expect(image.warnings.some((w) => w.code === "og-image-too-small")).toBe(tooSmall);
  });
});
