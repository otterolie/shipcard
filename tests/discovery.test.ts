import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { audit, checkPageSignals, checkSite, isAllowed, llmsTxtProblems, parseRobotsTxt, parseXRobotsTag } from "../src/index.js";
import { folderReader } from "../src/discovery/index.js";
import { extractMetaWithStats } from "../src/meta/extract.js";
import { cleanupTempDirs, makeTempDir, minimalHtml } from "./helpers.js";

afterEach(cleanupTempDirs);

const GOOD_LLMS = `# Example\n\n> Project boards for small teams.\n\n## Docs\n\n- [Pricing](https://example.com/pricing): plans\n`;

async function site(files: Record<string, string>): Promise<string> {
  const dir = await makeTempDir("shipcard-discovery-");
  for (const [name, body] of Object.entries(files)) {
    const dest = path.join(dir, name);
    await fs.mkdir(path.dirname(dest), { recursive: true });
    await fs.writeFile(dest, body);
  }
  return dir;
}

const codes = (warnings: Array<{ code: string }>) => warnings.map((w) => w.code);

describe("robots.txt rules", () => {
  it("uses the group naming the crawler, else the * group", () => {
    const robots = parseRobotsTxt("User-agent: *\nDisallow: /\n\nUser-agent: GPTBot\nAllow: /\n");
    expect(isAllowed(robots, "GPTBot")).toBe(true);
    expect(isAllowed(robots, "ClaudeBot")).toBe(false);
  });

  it("matches crawler names case-insensitively and shares a group across user-agent lines", () => {
    const robots = parseRobotsTxt("User-agent: gptbot\nUser-agent: CCBot\nDisallow: /\n");
    expect(isAllowed(robots, "GPTBot")).toBe(false);
    expect(isAllowed(robots, "CCBot")).toBe(false);
    expect(isAllowed(robots, "Googlebot")).toBe(true);
  });

  it("picks the longest matching rule and lets allow win a tie", () => {
    const robots = parseRobotsTxt("User-agent: *\nDisallow: /docs\nAllow: /docs/public\nDisallow: /a\nAllow: /a\n");
    expect(isAllowed(robots, "x", "/docs/private")).toBe(false);
    expect(isAllowed(robots, "x", "/docs/public/page")).toBe(true);
    expect(isAllowed(robots, "x", "/a")).toBe(true);
  });

  it("supports * and $ in patterns, and ignores an empty Disallow", () => {
    const robots = parseRobotsTxt("User-agent: *\nDisallow: /*.pdf$\nDisallow:\n");
    expect(isAllowed(robots, "x", "/files/report.pdf")).toBe(false);
    expect(isAllowed(robots, "x", "/files/report.pdf.html")).toBe(true);
    expect(isAllowed(robots, "x", "/")).toBe(true);
  });

  it("collects Sitemap lines and skips comments", () => {
    const robots = parseRobotsTxt("# hi\nSitemap: https://example.com/sitemap.xml # main\nUser-agent: *\nAllow: /\n");
    expect(robots.sitemaps).toEqual(["https://example.com/sitemap.xml"]);
  });
});

describe("site checks", () => {
  it("passes a site with robots.txt, a sitemap and llms.txt", async () => {
    const dir = await site({
      "robots.txt": "User-agent: *\nAllow: /\nSitemap: https://example.com/sitemap.xml\n",
      "llms.txt": GOOD_LLMS,
    });
    const result = await checkSite(folderReader([dir]), dir);
    expect(result.warnings).toEqual([]);
    expect(result.sitemap.location).toBe("https://example.com/sitemap.xml");
  });

  it("warns when AI search crawlers are blocked and notes blocked training crawlers", async () => {
    const dir = await site({
      "robots.txt": "User-agent: OAI-SearchBot\nDisallow: /\n\nUser-agent: GPTBot\nDisallow: /\n",
      "sitemap.xml": "<urlset/>",
      "llms.txt": GOOD_LLMS,
    });
    const result = await checkSite(folderReader([dir]), dir);
    const search = result.warnings.find((w) => w.code === "robots-blocks-ai-search")!;
    expect(search.severity).toBe("warning");
    expect(search.message).toContain("OAI-SearchBot");
    expect(result.warnings.find((w) => w.code === "robots-blocks-ai-training")?.severity).toBe("info");
    expect(result.robotsTxt.blocked.map((c) => c.token).sort()).toEqual(["GPTBot", "OAI-SearchBot"]);
  });

  it("reports a site that blocks every crawler as an error", async () => {
    const dir = await site({ "robots.txt": "User-agent: *\nDisallow: /\n" });
    const result = await checkSite(folderReader([dir]), dir);
    expect(result.warnings.find((w) => w.code === "robots-blocks-all")?.severity).toBe("error");
  });

  it("treats an HTML page served as robots.txt (SPA fallback) as missing", async () => {
    const dir = await site({ "robots.txt": "<!doctype html><html><body>app</body></html>" });
    const result = await checkSite(folderReader([dir]), dir);
    expect(result.robotsTxt.found).toBe(false);
    expect(codes(result.warnings)).toContain("robots-txt-missing");
  });

  it("flags a missing sitemap and llms.txt", async () => {
    const result = await checkSite(folderReader([await site({})]), "x");
    expect(codes(result.warnings)).toEqual(expect.arrayContaining(["sitemap-missing", "llms-txt-missing"]));
  });

  it("checks the llms.txt format", () => {
    expect(llmsTxtProblems(GOOD_LLMS)).toEqual([]);
    expect(llmsTxtProblems("Example site\nhttps://example.com")).toEqual([
      "does not start with a # title",
      "has no > summary line",
      "has no [name](url) links",
    ]);
  });
});

describe("page signals", () => {
  const signals = (html: string) => checkPageSignals(extractMetaWithStats(html).signals);

  it("flags noindex, nosnippet and noai directives", () => {
    const { warnings } = signals('<html lang="en"><head><meta name="robots" content="noindex, nosnippet, noai"></head></html>');
    expect(codes(warnings)).toEqual(
      expect.arrayContaining(["meta-robots-noindex", "meta-robots-nosnippet", "meta-robots-noai"]),
    );
  });

  it("collects schema.org types, including @graph, and flags invalid JSON-LD", () => {
    const valid = signals(
      '<html lang="en"><script type="application/ld+json">{"@graph":[{"@type":"Organization"},{"@type":["WebSite"]}]}</script></html>',
    );
    expect(valid.summary.structuredData).toEqual(["Organization", "WebSite"]);
    expect(valid.warnings).toEqual([]);

    const invalid = signals('<html lang="en"><script type="application/ld+json">{oops</script></html>');
    expect(codes(invalid.warnings)).toEqual(["jsonld-invalid"]);
  });

  it("notes a missing lang attribute and missing JSON-LD", () => {
    expect(codes(signals("<html><head></head></html>").warnings)).toEqual(["jsonld-missing", "html-lang-missing"]);
  });
});

describe("audit() discoverability", () => {
  it("adds site checks to folder audits and page signals to pages", async () => {
    const dir = await site({ "index.html": minimalHtml, "llms.txt": GOOD_LLMS });
    const report = await audit(dir, { offline: true });
    expect(report.discoverability?.llmsTxt.found).toBe(true);
    expect(report.pages[0].signals).toBeDefined();
  });

  it("leaves everything out with discovery: false", async () => {
    const dir = await site({ "index.html": minimalHtml });
    const report = await audit(dir, { offline: true, discovery: false });
    expect(report.discoverability).toBeUndefined();
    expect(report.pages[0].signals).toBeUndefined();
    expect(report.pages[0].warnings.some((w) => w.code.startsWith("jsonld"))).toBe(false);
  });

  it("does not run site checks for a single file", async () => {
    const dir = await site({ "index.html": minimalHtml });
    const report = await audit(path.join(dir, "index.html"), { offline: true });
    expect(report.discoverability).toBeUndefined();
  });

  it("skips network discovery when offline is true on URL audits and uses redirected origin otherwise", async () => {
    const requestedUrls: string[] = [];
    const fetchStub = (async (input: string | URL) => {
      const url = String(input);
      requestedUrls.push(url);
      if (url === "https://old.example.com/") {
        return {
          ok: true,
          status: 200,
          url: "https://www.example.com/",
          headers: new Headers({ "content-type": "text/html" }),
          text: async () => minimalHtml,
        } as unknown as Response;
      }
      if (url === "https://www.example.com/robots.txt") {
        return { ok: true, status: 200, text: async () => "User-agent: *\nAllow: /\nSitemap: https://www.example.com/sitemap.xml\n" } as unknown as Response;
      }
      return { ok: false, status: 404, text: async () => "" } as unknown as Response;
    }) as typeof fetch;

    const offlineReport = await audit("https://old.example.com/", {
      offline: true,
      validateImages: false,
      fetchImpl: fetchStub,
    });
    expect(offlineReport.discoverability).toBeUndefined();

    requestedUrls.length = 0;
    const liveReport = await audit("https://old.example.com/", {
      validateImages: false,
      fetchImpl: fetchStub,
    });
    expect(liveReport.discoverability?.source).toBe("https://www.example.com");
    expect(liveReport.discoverability?.robotsTxt.found).toBe(true);
    expect(requestedUrls).toContain("https://www.example.com/robots.txt");
  });

  it("flags per-page robots.txt blocks on disallowed subpaths without flagging allowed or noindex pages", async () => {
    const dir = await site({
      "robots.txt": "User-agent: *\nAllow: /\nDisallow: /docs/\nSitemap: https://example.com/sitemap.xml\n",
      "sitemap.xml": "<urlset/>",
      "llms.txt": GOOD_LLMS,
      "index.html": minimalHtml,
      "docs/guide.html": minimalHtml,
      "docs/private.html": '<html lang="en"><head><meta name="robots" content="noindex" /></head></html>',
    });

    const report = await audit(dir, { offline: true });
    const home = report.pages.find((p) => p.path === "/index.html")!;
    const guide = report.pages.find((p) => p.path === "/docs/guide.html")!;
    const priv = report.pages.find((p) => p.path === "/docs/private.html")!;

    expect(home.warnings.some((w) => w.code === "robots-blocks-page")).toBe(false);
    expect(guide.warnings.find((w) => w.code === "robots-blocks-page")?.message).toContain("/docs/guide.html");
    expect(priv.warnings.some((w) => w.code === "robots-blocks-page")).toBe(false);

    // Overrides can suppress per-page robots blocks on intentionally disallowed paths
    const suppressed = await audit(dir, {
      offline: true,
      overrides: [{ files: ["/docs/**"], suppress: ["robots-blocks-page"] }],
    });
    expect(
      suppressed.pages.find((p) => p.path === "/docs/guide.html")!.warnings.some((w) => w.code === "robots-blocks-page"),
    ).toBe(false);
  });

  it("parses global and bot-targeted X-Robots-Tag directives", () => {
    expect(parseXRobotsTag("noindex, nosnippet")).toEqual(["noindex", "nosnippet"]);
    expect(parseXRobotsTag("googlebot: noindex, nofollow")).toEqual(["noindex", "nofollow"]);
    expect(parseXRobotsTag("unrelatedbot: noindex")).toEqual([]);
    expect(parseXRobotsTag("unrelatedbot: noindex", "unrelatedbot")).toEqual(["noindex"]);
    expect(parseXRobotsTag("max-snippet:0, noindex")).toEqual(["max-snippet", "noindex"]);
  });
});
