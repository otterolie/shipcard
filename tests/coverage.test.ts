import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  audit,
  auditHtml,
  auditSitemap,
  checkSite,
  CODES,
  extractMeta,
  platformPreviews,
  validateImage,
  type ImageAudit,
} from "../src/index.js";
import { cleanupTempDirs, GOOD_PNG, makeTempDir, SAMPLE_SVG, SQUARE_PNG, TINY_PNG } from "./helpers.js";

afterEach(cleanupTempDirs);

describe("warning code fixture coverage", () => {
  it("triggers every warning code in CODES at least once via real fixtures", async () => {
    const seen = new Set<string>();
    const collect = (list: Array<{ code: string }> | undefined) => {
      for (const w of list ?? []) seen.add(w.code);
    };

    const dir = await makeTempDir("shipcard-cov-");
    await fs.mkdir(path.join(dir, "sub"), { recursive: true });
    await fs.writeFile(path.join(dir, "og.png"), GOOD_PNG);
    await fs.writeFile(path.join(dir, "tiny.png"), TINY_PNG);
    await fs.writeFile(path.join(dir, "square.png"), SQUARE_PNG);
    await fs.writeFile(path.join(dir, "card.svg"), SAMPLE_SVG);
    await fs.writeFile(path.join(dir, "corrupt.png"), Buffer.from("not-an-image"));
    await fs.writeFile(path.join(dir, "sub", "elsewhere.png"), GOOD_PNG);
    await fs.writeFile(path.join(dir, "big.png"), Buffer.concat([GOOD_PNG, Buffer.alloc(6 * 1024 * 1024)]));

    // 1. Empty + SPA shell + late meta + invalid twitter:card + duplicate core tags + bad URLs + placeholders + signals
    const spa = await auditHtml(
      `<!doctype html><html><head><title>Vite App</title><meta name="description" content="Lorem ipsum dolor sit amet" /></head><body><div id="root"></div><script type="module" src="/main.js"></script></body></html>`,
      { source: "spa.html", path: "/spa.html", validateImages: false },
    );
    collect(spa.warnings);
    for (const p of spa.platforms) collect(p.warnings);

    const padding = "/* " + "x".repeat(55 * 1024) + " */";
    const kitchenSink = await auditHtml(
      `<!doctype html><html><head>
        <style>${padding}</style>
        <meta name="robots" content="noindex, nosnippet, noai" />
        <script type="application/ld+json">{ invalid json</script>
        <meta property="og:title" content="Hi" />
        <meta property="og:title" content="Hi" />
        <meta property="og:description" content="Hi" />
        <meta property="og:image" content="https://example.com/tiny.png" />
        <meta property="og:image:width" content="1200" />
        <meta property="og:image:height" content="630" />
        <meta property="og:url" content="http://localhost:3000/" />
        <link rel="canonical" href="http://localhost:3000/" />
        <meta name="twitter:card" content="bogus" />
      </head></html>`,
      { source: path.join(dir, "ks.html"), path: "/ks.html", baseDir: dir },
    );
    collect(kitchenSink.warnings);
    for (const p of kitchenSink.platforms) collect(p.warnings);

    // 2. Relative URLs, placeholder URL, http://, data: URI, offline remote, missing local + elsewhere
    const relPage = await auditHtml(
      `<html><head>
        <meta property="og:title" content="Relative URLs test page" />
        <meta property="og:description" content="A description long enough to pass the description length check easily." />
        <meta property="og:url" content="/rel" />
        <link rel="canonical" href="/rel" />
        <meta property="og:image" content="https://your-site.com/img.png" />
      </head></html>`,
      { source: "rel.html", path: "/rel.html", baseDir: dir, offline: true },
    );
    collect(relPage.warnings);

    for (const src of [
      "./card.svg",
      "./square.png",
      "./corrupt.png",
      "./big.png",
      "/elsewhere.png",
      "http://localhost:3000/x.png",
      "http://example.com/x.png",
      "data:image/png;base64,AAAA",
    ]) {
      const img = await validateImage(src, { baseDir: dir, searchRoot: dir, offline: true });
      collect(img.warnings);
    }

    // 3. Remote image: external host, AVIF, bad content-type, network error, 404
    const okFetch = async (input: string | URL) => {
      const u = String(input);
      if (u.endsWith(".avif")) return new Response(GOOD_PNG, { status: 200, headers: { "content-type": "image/avif" } });
      if (u.endsWith(".txt")) return new Response(GOOD_PNG, { status: 200, headers: { "content-type": "text/plain" } });
      return new Response("Not Found", { status: 404 });
    };
    collect((await validateImage("https://cdn.example.com/a.avif", { baseDir: dir, fetchImpl: okFetch as typeof fetch })).warnings);
    collect((await validateImage("https://cdn.example.com/a.txt", { fetchImpl: okFetch as typeof fetch })).warnings);
    collect((await validateImage("https://cdn.example.com/missing.png", { fetchImpl: okFetch as typeof fetch })).warnings);
    collect(
      (
        await validateImage("https://cdn.example.com/net.png", {
          fetchImpl: (async () => {
            throw new TypeError("fetch failed", { cause: Object.assign(new Error("ENOTFOUND"), { code: "ENOTFOUND" }) });
          }) as typeof fetch,
        })
      ).warnings,
    );

    // 4. Platform-specific warnings (small card, imessage small, discord small embed, whatsapp >600KB, x-image-too-small, pinterest-image-not-vertical)
    const imgBase: ImageAudit = {
      source: "https://ex.com/og.png",
      resolvedSource: "https://ex.com/og.png",
      found: true,
      external: true,
      contentType: "image/png",
      width: 100,
      height: 100,
      sizeBytes: 700 * 1024,
      format: "png",
      warnings: [],
    };
    const pMeta1 = extractMeta(`<html><head><meta property="og:title" content="T"/><meta property="og:image" content="https://ex.com/og.png"/><meta name="twitter:card" content="summary_large_image"/></head></html>`);
    for (const p of platformPreviews(pMeta1, imgBase)) collect(p.warnings);
    const pMeta2 = extractMeta(`<html><head><meta property="og:title" content="T"/><meta property="og:image" content="https://ex.com/og.png"/></head></html>`);
    for (const p of platformPreviews(pMeta2, { ...imgBase, width: 400, height: 250 })) collect(p.warnings);
    for (const p of platformPreviews(pMeta2, { ...imgBase, width: 1200, height: 630 })) collect(p.warnings);
    for (const p of platformPreviews(extractMeta("<html><head></head></html>"), null)) collect(p.warnings);

    // 5. Site-wide duplicates & page-audit-failed
    const dupDir = await makeTempDir("shipcard-cov-dup-");
    const dupHtml = `<html><head><title>Duplicate Title Example</title><meta property="og:title" content="Duplicate Title Example"/><meta property="og:description" content="Exact same description repeated on two separate pages for testing."/><meta property="og:image" content="https://example.com/og.png"/></head></html>`;
    await fs.writeFile(path.join(dupDir, "a.html"), dupHtml);
    await fs.writeFile(path.join(dupDir, "b.html"), dupHtml);
    const someApps = await audit("https://clips.example/", {
      discovery: false,
      validateImages: false,
      fetchImpl: (async (_input: string | URL, init?: RequestInit) => {
        const forApp = new Headers(init?.headers).get("user-agent")?.startsWith("WhatsApp/");
        return new Response(`<title>Clips</title>${forApp ? '<meta property="og:title" content="Clips">' : ""}`, { headers: { "content-type": "text/html" } });
      }) as typeof fetch,
    });
    collect(someApps.pages[0].warnings);

    const dupReport = await audit(dupDir, { offline: true });
    collect(dupReport.siteWarnings);

    const failSitemap = await auditSitemap("https://example.com/sitemap.xml", {
      discovery: false,
      fetchImpl: (async (input: string | URL) => {
        if (String(input).endsWith("sitemap.xml")) {
          return new Response(`<urlset><url><loc>https://example.com/boom</loc></url></urlset>`, { status: 200 });
        }
        return new Response("Server error", { status: 500 });
      }) as typeof fetch,
    });
    for (const p of failSitemap.pages) collect(p.warnings);

    // 6. Discoverability codes (all variants)
    collect((await checkSite(async () => null, "empty")).warnings);
    collect(
      (
        await checkSite(async (p) => {
          if (p === "/robots.txt") return "User-agent: *\nDisallow: /\n";
          if (p === "/llms.txt") return "invalid llms file";
          return null;
        }, "blocked-all")
      ).warnings,
    );
    collect(
      (
        await checkSite(async (p) => {
          if (p === "/robots.txt") return "User-agent: GPTBot\nDisallow: /\nUser-agent: OAI-SearchBot\nDisallow: /\n";
          return null;
        }, "blocked-some")
      ).warnings,
    );

    // 7. HTTP X-Robots-Tag and per-page robots.txt blocks
    const xRobotsPage = await auditHtml(`<html lang="en"><head><title>${"A title that WhatsApp and iMessage cut off ".repeat(2)}</title></head></html>`, {
      source: "x.html",
      path: "/x.html",
      validateImages: false,
      responseRobots: ["noindex", "nosnippet"],
    });
    collect(xRobotsPage.warnings);
    for (const p of xRobotsPage.platforms) collect(p.warnings);

    const robotsSubDir = await makeTempDir("shipcard-cov-robots-sub-");
    await fs.mkdir(path.join(robotsSubDir, "docs"), { recursive: true });
    await fs.writeFile(path.join(robotsSubDir, "robots.txt"), "User-agent: *\nAllow: /\nDisallow: /docs/\n");
    await fs.writeFile(path.join(robotsSubDir, "docs", "page.html"), `<html lang="en"><head><title>Docs Page</title></head></html>`);
    const robotsSubReport = await audit(robotsSubDir, { offline: true, validateImages: false });
    for (const p of robotsSubReport.pages) collect(p.warnings);

    // 8. Sitemap and llms.txt entries that disagree with the build, and incomplete JSON-LD
    const staleDir = await makeTempDir("shipcard-cov-stale-");
    const entry = (p: string) => `<url><loc>https://example.com${p}</loc></url>`;
    for (const [name, body] of Object.entries({
      "index.html": `<html><head><link rel="canonical" href="https://example.com/"><script type="application/ld+json">{"@type":"Product"}</script></head></html>`,
      "moved.html": `<html><head><link rel="canonical" href="https://example.com/new"></head></html>`,
      "hidden.html": `<html><head><meta name="robots" content="noindex"></head></html>`,
      "unlisted.html": "<html><head></head></html>",
      "sitemap.xml": `<urlset>${["/", "/moved", "/hidden", "/gone"].map(entry).join("")}</urlset>`,
      "llms.txt": "# Site\n> Summary\n- [Gone](/gone)\n",
    })) {
      await fs.writeFile(path.join(staleDir, name), body);
    }
    const staleReport = await audit(staleDir, { offline: true, validateImages: false });
    collect(staleReport.discoverability?.warnings);
    for (const p of staleReport.pages) collect(p.warnings);

    const missing = Object.keys(CODES).filter((code) => !seen.has(code));
    expect(missing).toEqual([]);
  });
});
