import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { audit, renderPrComment, renderPreviewHtml, renderTerminal, toBriefReport } from "../src/index.js";
import type { AuditOptions } from "../src/index.js";
import { cleanupTempDirs, GOOD_PNG, makeTempDir } from "./helpers.js";

afterEach(cleanupTempDirs);

const html = (extra = "") => `<!doctype html><html lang="en"><head>
  <title>Example: project boards for small teams</title>
  <meta property="og:title" content="Example: project boards for small teams" />
  <meta property="og:description" content="Example keeps client work, tasks and updates in one shared board for small teams." />
  <meta property="og:image" content="https://example.com/og.png" />
  <meta name="twitter:card" content="summary_large_image" />
  <link rel="canonical" href="https://example.com/" />${extra}</head><body>Hello</body></html>`;

const AI_BLOCK = ["OAI-SearchBot", "ChatGPT-User", "Claude-SearchBot", "PerplexityBot", "GPTBot"]
  .map((bot) => `User-agent: ${bot}\nDisallow: /\n`)
  .join("\n");

/** Audit https://example.com/ with a stubbed robots.txt answer. */
function auditLive(robots: string | number | Error, head = "", options: AuditOptions = {}) {
  const fetchImpl = (async (input: string | URL | Request) => {
    const { pathname } = new URL(input instanceof Request ? input.url : String(input));
    if (pathname === "/") return new Response(html(head), { headers: { "content-type": "text/html" } });
    if (pathname === "/og.png") return new Response(new Uint8Array(GOOD_PNG), { headers: { "content-type": "image/png" } });
    if (pathname === "/robots.txt") {
      if (robots instanceof Error) throw robots;
      return typeof robots === "number" ? new Response("", { status: robots }) : new Response(robots);
    }
    return new Response("", { status: 404 });
  }) as typeof fetch;
  return audit("https://example.com/", { fetchImpl, ...options });
}

async function auditSite(robots: string | null, pages: Record<string, string>, options: AuditOptions = {}) {
  const dir = await makeTempDir("shipcard-verdict-");
  await fs.writeFile(path.join(dir, "og.png"), GOOD_PNG);
  if (robots !== null) await fs.writeFile(path.join(dir, "robots.txt"), robots);
  for (const [name, body] of Object.entries(pages)) await fs.writeFile(path.join(dir, name), body);
  return audit(dir, { offline: true, siteUrl: "https://example.com", ...options });
}

describe("search and AI verdict", () => {
  it("is open when nothing blocks search crawlers, including when only training is blocked", async () => {
    for (const robots of ["User-agent: *\nAllow: /", "User-agent: GPTBot\nDisallow: /", 404]) {
      const { summary } = await auditLive(robots);
      expect(summary.searchAccess?.status).toBe("open");
      expect(summary.verdict).toBe("Your link looks great when shared, and search and AI crawlers are allowed.");
    }
  });

  it("names the blocked products without changing the score", async () => {
    const { summary } = await auditLive(AI_BLOCK);
    expect(summary.score).toBe(100);
    expect(summary.searchAccess).toEqual({
      status: "partial",
      message: "robots.txt blocks ChatGPT, Claude and Perplexity from this page.",
    });
    expect(summary.verdict).toBe(
      "Your link looks great when shared, but robots.txt blocks ChatGPT, Claude and Perplexity from this page.",
    );
  });

  it("is blocked by a full disallow or noindex, and partial with nosnippet", async () => {
    expect((await auditLive("User-agent: *\nDisallow: /")).summary.searchAccess?.status).toBe("blocked");
    const noindex = await auditLive("", '<meta name="robots" content="noindex">');
    expect(noindex.summary.searchAccess?.status).toBe("blocked");
    expect(noindex.summary.verdict).toContain("but this page is marked noindex");
    expect((await auditLive("", '<meta name="robots" content="nosnippet">')).summary.searchAccess?.status).toBe("partial");
  });

  it("is unknown, not open, when the server fails to answer for robots.txt", async () => {
    for (const failure of [503, 429, new Error("socket hang up")]) {
      const report = await auditLive(failure);
      expect(report.summary.searchAccess?.status).toBe("unknown");
      expect(report.discoverability?.robotsTxt.unreadable).toBe(true);
      expect(report.discoverability?.warnings.map((w) => w.code)).not.toContain("robots-txt-missing");
      expect(renderTerminal(report, { color: false })).not.toContain("crawlers allowed");
    }
  });

  it("is left out when it was not checked", async () => {
    const { summary } = await auditLive("", "", { discovery: false });
    expect(summary.searchAccess).toBeUndefined();
    expect(summary.verdict).toBe("Your link looks great when shared.");
  });

  it("counts affected pages, skipping noindex pages and accepted blocks", async () => {
    const pages = { "index.html": html(), "admin.html": html(), "404.html": html('<meta name="robots" content="noindex">') };
    const robots = "User-agent: *\nDisallow: /admin.html";
    const partial = await auditSite(robots, pages);
    expect(partial.summary.searchAccess).toEqual({
      status: "partial",
      message: "robots.txt blocks search and AI crawlers from 1 of 2 pages.",
    });
    const accepted = await auditSite(robots, pages, {
      overrides: [{ files: ["/admin.html"], suppress: ["robots-blocks-page"] }],
    });
    expect(accepted.summary.searchAccess?.status).toBe("open");
    expect((await auditSite(null, pages)).summary.verdict).toBe(
      "All 2 pages look great when shared, and search and AI crawlers are allowed.",
    );
  });

  it("appears in every human and agent output", async () => {
    const report = await auditLive(AI_BLOCK);
    const terminal = renderTerminal(report, { color: false });
    expect(terminal).toContain("Link preview: 100/100 (Pass)\nSearch and AI: Partly blocked\n");
    expect(terminal).toContain(report.summary.verdict);
    expect(renderPreviewHtml(report)).toContain("Search and AI: Partly blocked.");
    expect(renderPrComment(report)).toContain(report.summary.verdict);
    expect(toBriefReport(report).summary.searchAccess?.status).toBe("partial");
  });
});
