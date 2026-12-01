import { describe, expect, it } from "vitest";
import { auditSitemap, parseSitemapXml } from "../src/index.js";
import { isSitemapUrl } from "../src/util/url.js";
import { GOOD_PNG } from "./helpers.js";

describe("sitemaps", () => {
  it("recognizes sitemap URLs and parses urlset / sitemapindex XML", () => {
    expect(isSitemapUrl("https://example.com/sitemap.xml")).toBe(true);
    expect(isSitemapUrl("https://example.com/sitemap-index.xml?v=1")).toBe(true);
    expect(isSitemapUrl("https://example.com/about")).toBe(false);

    const urlset = parseSitemapXml(`<?xml version="1.0" encoding="UTF-8"?>
      <urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
        <url><loc>https://example.com/</loc></url>
        <url><loc>https://example.com/blog?a=1&amp;b=2</loc></url>
      </urlset>`);
    expect(urlset.urls).toEqual(["https://example.com/", "https://example.com/blog?a=1&b=2"]);
    expect(urlset.sitemaps).toEqual([]);

    const index = parseSitemapXml(`<?xml version="1.0"?>
      <sitemapindex>
        <sitemap><loc>https://example.com/sitemap-0.xml</loc></sitemap>
      </sitemapindex>`);
    expect(index.sitemaps).toEqual(["https://example.com/sitemap-0.xml"]);
  });

  it("audits sitemap index + pages, respects ignore/maxPages, and deduplicates image fetches", async () => {
    let imageFetches = 0;
    const routes: Record<string, { body: string | Buffer; contentType: string }> = {
      "https://example.com/sitemap.xml": {
        contentType: "application/xml",
        body: `<sitemapindex><sitemap><loc>https://example.com/sitemap-pages.xml</loc></sitemap></sitemapindex>`,
      },
      "https://example.com/sitemap-pages.xml": {
        contentType: "application/xml",
        body: `<urlset>
          <url><loc>https://example.com/</loc></url>
          <url><loc>https://example.com/about</loc></url>
          <url><loc>https://example.com/admin/panel</loc></url>
          <url><loc>https://example.com/extra</loc></url>
        </urlset>`,
      },
      "https://example.com/": {
        contentType: "text/html",
        body: `<html><head>
          <title>Example: project boards for small teams</title>
          <meta name="description" content="Example keeps client work, tasks and updates in one shared board for small teams." />
          <meta property="og:title" content="Example: project boards for small teams" />
          <meta property="og:description" content="Example keeps client work, tasks and updates in one shared board for small teams." />
          <meta property="og:image" content="https://example.com/og.png" />
          <meta name="twitter:card" content="summary_large_image" />
          <link rel="canonical" href="https://example.com/" />
        </head></html>`,
      },
      "https://example.com/about": {
        contentType: "text/html",
        body: `<html><head>
          <title>About Example and the people behind it</title>
          <meta name="description" content="Who builds Example, why it exists, and how to get in touch with the team in Rotterdam." />
          <meta property="og:title" content="About Example and the people behind it" />
          <meta property="og:description" content="Who builds Example, why it exists, and how to get in touch with the team in Rotterdam." />
          <meta property="og:image" content="https://example.com/og.png" />
          <meta name="twitter:card" content="summary_large_image" />
          <link rel="canonical" href="https://example.com/about" />
        </head></html>`,
      },
      "https://example.com/og.png": {
        contentType: "image/png",
        body: GOOD_PNG,
      },
    };

    const mockFetch = async (input: string | URL) => {
      const url = String(input);
      if (url === "https://example.com/og.png") imageFetches++;
      const entry = routes[url];
      if (!entry) return new Response("Not Found", { status: 404 });
      return new Response(entry.body, {
        status: 200,
        headers: { "content-type": entry.contentType },
      });
    };

    const report = await auditSitemap("https://example.com/sitemap.xml", {
      fetchImpl: mockFetch as typeof fetch,
      ignore: ["/admin/**"],
      maxPages: 2,
    });

    expect(report.target.type).toBe("sitemap");
    expect(report.pages).toHaveLength(2);
    expect(report.summary.score).toBe(100);
    expect(report.skipped).toEqual([{ path: "https://example.com/admin/panel", reason: "ignored" }]);
    // Shared og.png across both pages should only be fetched once!
    expect(imageFetches).toBe(1);
  });
});
