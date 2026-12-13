import { describe, expect, it } from "vitest";
import {
  auditSitemap,
  auditUrl,
  NotHtmlError,
  parseSitemapXml,
  renderTerminal,
  toBriefReport,
  toJsonReport,
} from "../src/index.js";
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
    expect(report.summary.sitemapUrls).toBe(4);
    expect(report.summary.sitemapUrlsPartial).toBeUndefined();

    const terminal = renderTerminal(report, { color: false });
    expect(terminal).toContain("Audited 2 of 4 sitemap URLs (raise --max-pages to scan more).");
  });

  it("skips non-HTML URLs in sitemaps and rejects them in single-URL audits", async () => {
    const goodHtml = `<!doctype html><html lang="en"><head>
      <title>Example: project boards for small teams</title>
      <meta property="og:title" content="Example: project boards for small teams" />
      <meta property="og:description" content="Example keeps client work, tasks and updates in one shared board for small teams." />
      <meta property="og:image" content="https://example.com/og.png" />
      <meta name="twitter:card" content="summary_large_image" />
      <link rel="canonical" href="https://example.com/" />
    </head></html>`;

    const routes: Record<string, { body: string | Buffer; contentType: string }> = {
      "https://example.com/sitemap.xml": {
        contentType: "application/xml",
        body: `<urlset>
          <url><loc>https://example.com/</loc></url>
          <url><loc>https://example.com/llms.txt</loc></url>
          <url><loc>https://example.com/guide.md</loc></url>
        </urlset>`,
      },
      "https://example.com/": { contentType: "text/html; charset=utf-8", body: goodHtml },
      "https://example.com/llms.txt": { contentType: "text/plain; charset=utf-8", body: "# Example\n> Summary\n" },
      "https://example.com/guide.md": { contentType: "text/markdown", body: "# Guide\n" },
      "https://example.com/og.png": { contentType: "image/png", body: GOOD_PNG },
    };

    const mockFetch = async (input: string | URL) => {
      const entry = routes[String(input)];
      if (!entry) return new Response("Not Found", { status: 404 });
      return new Response(entry.body, {
        status: 200,
        headers: { "content-type": entry.contentType },
      });
    };

    const report = await auditSitemap("https://example.com/sitemap.xml", {
      fetchImpl: mockFetch as typeof fetch,
      discovery: false,
    });

    expect(report.pages).toHaveLength(1);
    expect(report.summary.score).toBe(100);
    expect(report.summary.minScore).toBe(100);
    expect(report.summary.failed).toBe(0);
    expect(report.skipped).toEqual([
      { path: "https://example.com/llms.txt", reason: "not-html" },
      { path: "https://example.com/guide.md", reason: "not-html" },
    ]);

    const json = toJsonReport(report);
    expect(json.actions.filter((a) => a.pages.some((p) => p.endsWith("llms.txt") || p.endsWith("guide.md")))).toEqual([]);

    const brief = toBriefReport(report);
    expect(brief.summary.sitemapUrls).toBe(3);
    expect(renderTerminal(report, { color: false })).not.toContain("raise --max-pages");

    await expect(
      auditUrl("https://example.com/llms.txt", { fetchImpl: mockFetch as typeof fetch }),
    ).rejects.toThrow(NotHtmlError);
  });

  it("marks sitemapUrlsPartial when a sitemap index stops before reading all child sitemaps", async () => {
    const html = `<html><head>
      <title>Example: project boards for small teams</title>
      <meta property="og:title" content="Example: project boards for small teams" />
      <meta property="og:description" content="Example keeps client work, tasks and updates in one shared board for small teams." />
      <meta property="og:image" content="https://example.com/og.png" />
      <meta name="twitter:card" content="summary_large_image" />
      <link rel="canonical" href="https://example.com/" />
    </head></html>`;

    const routes: Record<string, { body: string | Buffer; contentType: string }> = {
      "https://example.com/sitemap.xml": {
        contentType: "application/xml",
        body: `<sitemapindex>
          <sitemap><loc>https://example.com/s1.xml</loc></sitemap>
          <sitemap><loc>https://example.com/s2.xml</loc></sitemap>
        </sitemapindex>`,
      },
      "https://example.com/s1.xml": {
        contentType: "application/xml",
        body: `<urlset>
          <url><loc>https://example.com/a</loc></url>
          <url><loc>https://example.com/b</loc></url>
          <url><loc>https://example.com/c</loc></url>
        </urlset>`,
      },
      "https://example.com/s2.xml": {
        contentType: "application/xml",
        body: `<urlset><url><loc>https://example.com/d</loc></url></urlset>`,
      },
      "https://example.com/a": { contentType: "text/html", body: html },
      "https://example.com/b": { contentType: "text/html", body: html },
      "https://example.com/og.png": { contentType: "image/png", body: GOOD_PNG },
    };

    const mockFetch = async (input: string | URL) => {
      const entry = routes[String(input)];
      if (!entry) return new Response("Not Found", { status: 404 });
      return new Response(entry.body, { status: 200, headers: { "content-type": entry.contentType } });
    };

    const report = await auditSitemap("https://example.com/sitemap.xml", {
      fetchImpl: mockFetch as typeof fetch,
      maxPages: 2,
      discovery: false,
    });

    expect(report.summary.sitemapUrls).toBe(3);
    expect(report.summary.sitemapUrlsPartial).toBe(true);
    expect(renderTerminal(report, { color: false })).toContain(
      "Audited 2 of at least 3 sitemap URLs (raise --max-pages to scan more).",
    );
  });
});
