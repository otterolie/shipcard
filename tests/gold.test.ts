import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { audit, GOLD_CODES, goldStatus, renderPrComment, renderPreviewHtml, renderTerminal } from "../src/index.js";
import type { AuditOptions } from "../src/index.js";
import { cleanupTempDirs, GOOD_PNG, makeTempDir } from "./helpers.js";

afterEach(cleanupTempDirs);

const ALT = '<meta property="og:image:alt" content="The Example logo" />';
const JSONLD = '<script type="application/ld+json">{"@context":"https://schema.org","@type":"WebSite","name":"Example","url":"https://example.com/"}</script>';
const ROBOTS = "User-agent: *\nAllow: /\nSitemap: https://example.com/sitemap.xml";

async function auditSite(head: string, { robots = ROBOTS, sitemap = true } = {}, options: AuditOptions = {}) {
  const dir = await makeTempDir("shipcard-gold-");
  await fs.writeFile(path.join(dir, "og.png"), GOOD_PNG);
  if (robots) await fs.writeFile(path.join(dir, "robots.txt"), robots);
  if (sitemap) await fs.writeFile(path.join(dir, "sitemap.xml"), "<urlset><url><loc>https://example.com/</loc></url></urlset>");
  await fs.writeFile(
    path.join(dir, "index.html"),
    `<!doctype html><html lang="en"><head>
  <title>Example: project boards for small teams</title>
  <meta property="og:title" content="Example: project boards for small teams" />
  <meta property="og:description" content="Example keeps client work, tasks and updates in one shared board for small teams." />
  <meta property="og:image" content="https://example.com/og.png" />
  <meta name="twitter:card" content="summary_large_image" />
  <link rel="canonical" href="https://example.com/" />${head}</head><body>Hello</body></html>`,
  );
  return audit(dir, { offline: true, siteUrl: "https://example.com", ...options });
}

describe("gold", () => {
  it("is earned at 100 with everything around the preview in order, without llms.txt", async () => {
    const report = await auditSite(ALT + JSONLD);
    expect(report.summary.score).toBe(100);
    expect(report.summary.gold).toEqual({ earned: true, missing: [] });
    expect(report.discoverability?.warnings.map((w) => w.code)).toContain("llms-txt-missing");
    expect(renderTerminal(report, { color: false })).toContain("Gold: Earned");
    expect(renderPreviewHtml(report)).toContain('class="gold-tag"');
    expect(renderPreviewHtml(report)).toContain("<span>Gold</span>");
    expect(renderPrComment(report)).toContain("100/100 · **Gold**");
  });

  it("names what is left without changing the score", async () => {
    const report = await auditSite("", { robots: "", sitemap: false });
    expect(report.summary.score).toBe(100);
    expect(report.summary.gold).toEqual({
      earned: false,
      missing: ["og-image-alt-missing", "jsonld-missing", "sitemap-missing", "robots-txt-missing"],
    });
    expect(renderTerminal(report, { color: false })).toContain(
      "Gold: Not yet. Still to fix: image alt text, structured data, a sitemap and a robots.txt",
    );
    expect(renderPreviewHtml(report)).toContain("Not Gold yet.");
    expect(renderPrComment(report)).toContain("**Next level (Gold):** Still to fix:");
  });

  it("is not earned by hiding a warning or by blocking AI search", async () => {
    const hidden = await auditSite(JSONLD, {}, { overrides: [{ files: ["/**"], suppress: ["og-image-alt-missing"] }] });
    expect(hidden.summary.gold?.missing).toEqual(["og-image-alt-missing"]);
    const blocked = await auditSite(ALT + JSONLD, { robots: `${ROBOTS}\n\nUser-agent: OAI-SearchBot\nDisallow: /` });
    expect(blocked.summary.gold?.missing).toContain("robots-blocks-ai-search");
  });

  it("is left out below 100 points or when the site files were not checked", async () => {
    expect((await auditSite('<meta property="og:title" content="Again" />', {}, { discovery: false })).summary.gold).toBeUndefined();
    const low = await auditSite(ALT + JSONLD);
    low.summary.minScore = 99;
    expect(goldStatus(low)).toBeUndefined();
    expect(goldStatus({ ...(await auditSite(ALT + JSONLD)), discoverability: { robotsTxt: { unreadable: true }, warnings: [] } })).toBeUndefined();
  });

  it("ignores noindex pages when checking Gold on a multi-page site", async () => {
    const dir = await makeTempDir("shipcard-gold-noindex-");
    await fs.writeFile(path.join(dir, "og.png"), GOOD_PNG);
    await fs.writeFile(path.join(dir, "robots.txt"), ROBOTS);
    await fs.writeFile(path.join(dir, "sitemap.xml"), "<urlset><url><loc>https://example.com/</loc></url></urlset>");
    const pageHtml = (extra: string) => `<!doctype html><html lang="en"><head>
  <title>Example: project boards for small teams</title>
  <meta property="og:title" content="Example: project boards for small teams" />
  <meta property="og:description" content="Example keeps client work, tasks and updates in one shared board for small teams." />
  <meta property="og:image" content="https://example.com/og.png" />
  <meta name="twitter:card" content="summary_large_image" />
  <link rel="canonical" href="https://example.com/" />${ALT}${JSONLD}${extra}</head><body>Hello</body></html>`;
    await fs.writeFile(path.join(dir, "index.html"), pageHtml(""));
    await fs.writeFile(path.join(dir, "thanks.html"), pageHtml('<meta name="robots" content="noindex" />'));
    const report = await audit(dir, { offline: true, siteUrl: "https://example.com" });
    expect(report.summary.pagesScanned).toBe(1);
    expect(report.summary.notScored).toBe(1);
    expect(report.summary.gold).toEqual({ earned: true, missing: [] });
  });

  it("only uses codes that exist", async () => {
    const source = await fs.readFile(new URL("../src/codes.ts", import.meta.url), "utf8");
    for (const code of Object.keys(GOLD_CODES)) expect(source).toContain(`"${code}"`);
  });
});
