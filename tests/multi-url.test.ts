import { describe, expect, it } from "vitest";
import { audit, extractMetaWithStats, platformPreviews, toBriefReport } from "../src/index.js";
import { parseCli } from "../src/cli/args.js";

const page = (title: string) =>
  `<!doctype html><html lang="en"><head><title>${title}</title><meta property="og:title" content="${title}"></head><body>x</body></html>`;

function site(asked: string[] = []): typeof fetch {
  return (async (input: string | URL) => {
    const url = String(input);
    asked.push(url);
    if (url.endsWith("/robots.txt")) return new Response("User-agent: *\nAllow: /\n");
    if (/\/(a|b)$/.test(url)) return new Response(page(`Page ${url.at(-1)}`), { headers: { "content-type": "text/html" } });
    return new Response("", { status: 404 });
  }) as typeof fetch;
}

describe("several URLs", () => {
  it("audits them into one report and reads the site files once", async () => {
    const asked: string[] = [];
    const urls = ["https://acme.dev/a", "https://acme.dev/b", "https://acme.dev/a"];
    const report = await audit(urls, { fetchImpl: site(asked) });
    expect(report.target).toEqual({ type: "urls", input: "https://acme.dev/a https://acme.dev/b" });
    expect(report.pages.map((p) => p.path)).toEqual(["https://acme.dev/a", "https://acme.dev/b"]);
    expect(report.summary.pagesScanned).toBe(2);
    expect(report.discoverability?.source).toBe("https://acme.dev");
    expect(asked.filter((u) => u.endsWith("/robots.txt"))).toHaveLength(1);
    expect(toBriefReport(report).pages).toHaveLength(2);
  });

  it("keeps the other pages when one fails", async () => {
    const report = await audit(["https://acme.dev/a", "https://acme.dev/gone"], { fetchImpl: site() });
    expect(report.pages).toHaveLength(2);
    expect(report.summary.failed).toBeGreaterThan(0);
  });

  it("treats a list of one as a single page", async () => {
    expect((await audit(["https://acme.dev/a"], { fetchImpl: site() })).target.type).toBe("url");
  });

  it("refuses pages of different sites and targets that are not pages", async () => {
    await expect(audit(["https://acme.dev/a", "https://other.dev/a"], { fetchImpl: site() })).rejects.toThrow(/one site/);
    await expect(audit(["https://acme.dev/a", "./dist"], { fetchImpl: site() })).rejects.toThrow(/page URLs/);
  });

  it("parses them on the command line, also after --preview", () => {
    const parsed = parseCli(["--preview", "https://acme.dev/a", "https://acme.dev/b"]);
    if (typeof parsed === "string") throw new Error("unexpected");
    expect([parsed.target, ...parsed.opts.moreUrls]).toEqual(["https://acme.dev/a", "https://acme.dev/b"]);
    expect(parsed.opts.preview).toBe("shipcard-preview.html");
    expect(() => parseCli(["./dist", "./out"])).toThrow(/Unexpected arguments/);
    expect(() => parseCli(["https://acme.dev/a", "https://acme.dev/sitemap.xml"])).toThrow(/page URLs/);
  });
});

describe("reading the page", () => {
  it("reads every JSON-LD block, as Yoast and WooCommerce print them", async () => {
    const html = `<html lang="en"><head><title>T</title>
      <script type="application/ld+json" class="yoast-schema-graph">{"@context":"https://schema.org","@graph":[{"@type":"WebPage"},{"@type":"Organization","name":"A"}]}</script>
      </head><body><template><p>cart</p></template>
      <script type="application/ld+json">{"@context":"https:\\/\\/schema.org\\/","@type":"Product","name":"B"}</script></body></html>`;
    const fetchImpl = (async (u: string | URL) =>
      String(u) === "https://acme.dev/" ? new Response(html, { headers: { "content-type": "text/html" } }) : new Response("", { status: 404 })) as typeof fetch;
    const report = await audit("https://acme.dev/", { fetchImpl });
    expect(report.pages[0].signals?.structuredData).toEqual(["WebPage", "Organization", "Product"]);
  });

  it("leaves loading hints out of raw links", () => {
    const { links } = extractMetaWithStats(
      `<link rel="stylesheet" href="/a.css"><link rel="preload" href="/f.woff2"><link rel="alternate stylesheet" href="/b.css"><link rel="canonical" href="https://acme.dev/">`,
    ).meta.raw;
    expect(links).toEqual({ alternate: ["/b.css"], canonical: ["https://acme.dev/"] });
  });

  it("notes which platforms cut a 65-character title", () => {
    const { meta } = extractMetaWithStats(page("x".repeat(65)));
    const cut = platformPreviews(meta, null).filter((p) => p.warnings.some((w) => w.code === "platform-title-truncated"));
    expect(cut.map((p) => p.platform)).toEqual(["whatsapp", "imessage"]);
    expect(cut[0].warnings.at(-1)?.severity).toBe("info");
  });
});
