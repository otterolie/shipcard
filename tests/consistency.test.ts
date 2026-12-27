import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  audit,
  checkPageSignals,
  publicPageUrl,
  refreshLinks,
  renderPrComment,
  renderPreviewHtml,
  renderTerminal,
  toBriefReport,
  type AuditOptions,
} from "../src/index.js";
import { extractMetaWithStats } from "../src/meta/extract.js";
import { cleanupTempDirs, makeTempDir } from "./helpers.js";

afterEach(cleanupTempDirs);

const ORIGIN = "https://example.com";
const page = (canonical: string | null, head = "") =>
  `<!doctype html><html lang="en"><head><title>A page about things</title>${canonical ? `<link rel="canonical" href="${canonical}">` : ""}${head}</head><body>Hi</body></html>`;
const sitemap = (...urls: string[]) => `<urlset>${urls.map((u) => `<url><loc>${u}</loc></url>`).join("")}</urlset>`;
const llms = (...links: string[]) => `# Site\n> Summary\n## Pages\n${links.map((l) => `- [x](${l})`).join("\n")}\n`;

async function auditSite(files: Record<string, string>, options: AuditOptions = {}, sub = "") {
  const dir = await makeTempDir("shipcard-consistency-");
  for (const [name, body] of Object.entries(files)) {
    const dest = path.join(dir, name);
    await fs.mkdir(path.dirname(dest), { recursive: true });
    await fs.writeFile(dest, body);
  }
  return audit(path.join(dir, sub), { offline: true, validateImages: false, ...options });
}

const NEW_CODES = /^(sitemap-(url|pages)-|llms-txt-broken)/;
async function findings(files: Record<string, string>, options?: AuditOptions, sub?: string) {
  const report = await auditSite(files, options, sub);
  return Object.fromEntries(
    (report.discoverability?.warnings ?? []).filter((w) => NEW_CODES.test(w.code)).map((w) => [w.code, w.message]),
  );
}

describe("sitemap and llms.txt against the build", () => {
  it("reports dead, noindex, non-canonical and unlisted pages, and dead llms.txt links", async () => {
    const result = await findings({
      "index.html": page(`${ORIGIN}/`),
      "about/index.html": page(`${ORIGIN}/about`),
      "old.html": page(`${ORIGIN}/new`),
      "hidden.html": page(null, '<meta name="robots" content="noindex">'),
      "unlisted.html": page(null),
      "404.html": page(null),
      "robots.txt": `User-agent: *\nAllow: /\nSitemap: ${ORIGIN}/sitemap.xml\n`,
      "sitemap.xml": sitemap(`${ORIGIN}/`, `${ORIGIN}/about/`, `${ORIGIN}/old`, `${ORIGIN}/hidden`, `${ORIGIN}/gone`),
      "llms.txt": llms(`${ORIGIN}/about`, "/missing.md", "https://other.example/x", "#top"),
    });
    expect(result).toEqual({
      "sitemap-url-not-found": `The sitemap lists 1 URL with no file in the build: ${ORIGIN}/gone.`,
      "sitemap-url-noindex": `The sitemap lists 1 noindex page: ${ORIGIN}/hidden.`,
      "sitemap-url-not-canonical": `The sitemap lists 1 URL whose page has a different canonical: ${ORIGIN}/old (canonical ${ORIGIN}/new).`,
      "sitemap-pages-missing": "1 indexable page is not in the sitemap: /unlisted.html.",
      "llms-txt-broken-link": `llms.txt links to 1 URL with no file in the build: ${ORIGIN}/missing.md.`,
    });
  });

  it("honours overrides and gives agents an action with a source file", async () => {
    const files = {
      "index.html": page(`${ORIGIN}/`),
      "a.html": page(null),
      "sitemap.xml": sitemap(`${ORIGIN}/`, `${ORIGIN}/a`, `${ORIGIN}/app/live`),
    };
    const brief = toBriefReport(await auditSite(files));
    expect(brief.actions.find((a) => a.id === "fix-discovery-sitemap-url-not-found")?.sourceFiles).toEqual([
      "public/sitemap.xml",
    ]);
    const overrides = [{ files: ["/app/**"], suppress: ["sitemap-url-not-found" as const] }];
    expect(await findings(files, { overrides })).toEqual({});
  });

  it("reads a sitemap index on a subpath site and ignores the rest of the domain", async () => {
    const base = "https://user.github.io/repo";
    expect(
      await findings({
        "index.html": page(`${base}/`),
        "docs.html": page(`${base}/docs`),
        "robots.txt": `User-agent: *\nAllow: /\nSitemap: ${base}/sitemap-index.xml\n`,
        "sitemap-index.xml": `<sitemapindex><sitemap><loc>${base}/pages.xml</loc></sitemap></sitemapindex>`,
        "pages.xml": sitemap(`${base}/`, `${base}/docs`, `${base}/gone`, "https://user.github.io/other"),
      }),
    ).toEqual({ "sitemap-url-not-found": `The sitemap lists 1 URL with no file in the build: ${base}/gone.` });
  });

  it("does not call pages unlisted when part of the sitemap could not be read", async () => {
    expect(
      await findings({
        "index.html": page(`${ORIGIN}/`),
        "a.html": page(null),
        "sitemap.xml": `<sitemapindex><sitemap><loc>${ORIGIN}/elsewhere.xml</loc></sitemap></sitemapindex>`,
      }),
    ).toEqual({});
  });

  it("never reads outside the build folder", async () => {
    const result = await findings(
      {
        "secret.xml": sitemap(`${ORIGIN}/leaked`),
        "site/index.html": page(`${ORIGIN}/`),
        "site/a.html": page(null),
        "site/robots.txt": `User-agent: *\nAllow: /\nSitemap: ${ORIGIN}/..%2fsecret.xml\n`,
      },
      {},
      "site",
    );
    expect(result).toEqual({});
  });

  it.each([
    ["an SPA with one page", {}],
    ["a 200.html fallback", { "b.html": page(null), "200.html": page(null) }],
    ["200 rewrites", { "b.html": page(null), "_redirects": "/* /index.html 200\n" }],
    ["a worker", { "b.html": page(null), "_worker.js": "" }],
  ])("does not guess at routes for %s", async (_name, extra) => {
    const result = await findings({
      "index.html": page(`${ORIGIN}/`),
      "sitemap.xml": sitemap(`${ORIGIN}/`, `${ORIGIN}/b`, `${ORIGIN}/dynamic`),
      "llms.txt": llms(`${ORIGIN}/dynamic`),
      ...extra,
    });
    expect(result).toEqual({});
  });

  it("does not guess at routes when only a framework's source public/ folder has HTML", async () => {
    const result = await findings({
      "package.json": '{"dependencies":{"next":"16.0.0"}}',
      "next.config.js": "",
      "app/layout.tsx": "",
      "public/offline.html": page(null),
      "public/widget.html": page(null),
      "public/sitemap.xml": sitemap(`${ORIGIN}/`, `${ORIGIN}/shop`),
      "public/llms.txt": llms(`${ORIGIN}/shop`),
    });
    expect(result["sitemap-url-not-found"]).toBeUndefined();
    expect(result["llms-txt-broken-link"]).toBeUndefined();
  });

  it("flags noindex pages on live sitemap audits", async () => {
    const report = await audit(`${ORIGIN}/sitemap.xml`, {
      validateImages: false,
      fetchImpl: (async (input: string | URL) => {
        const url = String(input);
        if (url.endsWith("/sitemap.xml")) return new Response(sitemap(`${ORIGIN}/`, `${ORIGIN}/x`));
        if (url === `${ORIGIN}/x`) {
          return new Response(page(null), { headers: { "content-type": "text/html", "x-robots-tag": "noindex" } });
        }
        if (url === `${ORIGIN}/`) return new Response(page(`${ORIGIN}/`), { headers: { "content-type": "text/html" } });
        return new Response("", { status: 404 });
      }) as typeof fetch,
    });
    expect(report.discoverability?.warnings.find((w) => w.code === "sitemap-url-noindex")?.message).toContain(`${ORIGIN}/x`);
  });
});

describe("published site folders", () => {
  it("treats build/ as a page when the folder itself is the site", async () => {
    const report = await auditSite({
      "index.html": page(null),
      "robots.txt": "User-agent: *\nAllow: /\n",
      "build/index.html": page(null),
    });
    expect(report.pages.map((p) => p.path)).toEqual(["/build/index.html", "/index.html"]);
  });

  it("still prefers dist/ when it is a full site", async () => {
    const report = await auditSite({
      "index.html": page(null),
      "robots.txt": "User-agent: *\n",
      "dist/index.html": page(null),
      "dist/robots.txt": "User-agent: *\n",
    });
    expect(report.pages.map((p) => p.path)).toEqual(["/index.html"]);
    expect(report.pages[0].source).toContain(`${path.sep}dist${path.sep}`);
  });
});

describe("JSON-LD required properties", () => {
  const messages = (...blocks: unknown[]) => {
    const html = blocks.map((b) => `<script type="application/ld+json">${JSON.stringify(b)}</script>`).join("");
    return checkPageSignals(extractMetaWithStats(`<html lang="en"><head>${html}</head></html>`).signals, { home: true })
      .warnings.filter((w) => w.code === "jsonld-missing-fields")
      .map((w) => w.message);
  };

  it.each([
    [{ "@type": "Product", name: "Mug" }, "Product is missing one of offers, review or aggregateRating."],
    [{ "@type": "Product", name: "Mug", offers: { "@type": "Offer", price: "" } }, "Product is missing offers.price."],
    [{ "@type": "Product", name: "Mug", offers: { "@type": "AggregateOffer", lowPrice: 1 } }, "Product is missing offers.priceCurrency."],
    [{ "@type": "https://schema.org/LocalBusiness", name: "Cafe" }, "LocalBusiness is missing address."],
    [{ "@graph": [{ "@type": "WebSite", name: "Site" }] }, "WebSite is missing url."],
    [
      { "@type": "BreadcrumbList", itemListElement: [{ position: 1, name: "Home" }, { position: 2, name: "Here" }] },
      "BreadcrumbList is missing itemListElement[0].item.",
    ],
  ])("reports %j", (block, expected) => {
    expect(messages(block)).toEqual([`JSON-LD ${expected}`]);
  });

  it("asks for WebSite properties on the home page only", async () => {
    const markup = '<script type="application/ld+json">{"@type":"WebSite","name":"Site"}</script>';
    const report = await auditSite({ "index.html": page(null, markup), "about.html": page(null, markup) });
    const flagged = report.pages.filter((p) => p.warnings.some((w) => w.code === "jsonld-missing-fields"));
    expect(flagged.map((p) => p.path)).toEqual(["/index.html"]);
  });

  it("accepts complete nodes, free products, @id references and types without requirements", () => {
    expect(
      messages(
        { "@type": "Product", name: "Mug", offers: [{ "@type": "Offer", price: 0 }] },
        { "@type": "Product", name: "Cup", offers: { "@id": "#offer" } },
        { "@id": "#offer", "@type": "Offer", priceSpecification: { price: 5 } },
        { "@type": "WebSite", "@id": "#site", name: "Site" },
        { "@type": "WebSite", "@id": "#site", url: ORIGIN },
        { "@type": "WebSite", "@id": "#elsewhere" },
        { "@type": "BreadcrumbList", itemListElement: [{ position: 1, item: { "@id": "/a", name: "A" } }, { position: 2, name: "B" }] },
        { "@type": "Article" },
        { "@type": "FAQPage" },
        { "@type": "constructor" },
        null,
      ),
    ).toEqual([]);
  });
});

describe("cache refresh links", () => {
  it("encodes the page URL", () => {
    expect(refreshLinks("https://example.com/a?b=1&c=2").map((l) => l.url)).toEqual([
      "https://developers.facebook.com/tools/debug/?q=https%3A%2F%2Fexample.com%2Fa%3Fb%3D1%26c%3D2",
      "https://www.linkedin.com/post-inspector/inspect/https%3A%2F%2Fexample.com%2Fa%3Fb%3D1%26c%3D2",
    ]);
  });

  it("appears in previews and PR comments for pages with a public URL only", async () => {
    const report = await auditSite({ "index.html": page(`${ORIGIN}/`), "local.html": page("http://localhost:3000/x") });
    expect(report.pages.map(publicPageUrl)).toEqual([`${ORIGIN}/`, null]);
    expect(renderPreviewHtml(report).match(/post-inspector/g)).toHaveLength(1);
    expect(renderPrComment(report).match(/post-inspector/g)).toHaveLength(1);
    expect(renderTerminal(report)).not.toContain("post-inspector");
  });

  it("appears in terminal output for live URLs", async () => {
    const report = await audit(`${ORIGIN}/`, {
      validateImages: false,
      discovery: false,
      fetchImpl: (async () => new Response(page(null), { headers: { "content-type": "text/html" } })) as typeof fetch,
    });
    expect(renderTerminal(report, { color: false })).toContain("LinkedIn: https://www.linkedin.com/post-inspector/");
  });
});
