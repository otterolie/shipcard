import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { audit, auditFolder, fixesForPage, NoHtmlFilesError, renderTerminal, toBriefReport } from "../src/index.js";
import { matchesGlob } from "../src/util/glob.js";
import { cleanupTempDirs, GOOD_PNG, makeTempDir, tempSite, TINY_PNG } from "./helpers.js";

afterEach(cleanupTempDirs);

describe("audit() dispatch", () => {
  it("audits a single .html file with target.type === 'file' and single-page terminal output", async () => {
    const dir = await tempSite();
    const report = await audit(path.join(dir, "index.html"), { validateImages: false });
    expect(report.target.type).toBe("file");
    expect(report.pages).toHaveLength(1);
    expect(report.pages[0].path).toBe("/index.html");
    expect(report.summary.pagesScanned).toBe(1);

    const out = renderTerminal(report, { color: false });
    expect(out).toContain("Checks:");
    expect(out).toContain("Metadata:");
    expect(out).toContain("Platforms:");
    expect(out).not.toMatch(/\x1b\[/);
  });

  it("audits a folder (skips node_modules)", async () => {
    const dir = await tempSite();
    const report = await audit(dir, { validateImages: false });
    expect(report.pages.map((p) => p.path).sort()).toEqual(["/blog/post.html", "/index.html"]);
    expect(report.target.type).toBe("folder");
  });

  it("throws a clear error for missing targets", async () => {
    await expect(audit("/tmp/shipcard-does-not-exist-xyz")).rejects.toThrow(/Target not found/);
  });
});

describe("auditFolder walk", () => {
  it("throws NoHtmlFilesError on empty folders", async () => {
    const dir = await makeTempDir("shipcard-empty-");
    await expect(auditFolder(dir)).rejects.toBeInstanceOf(NoHtmlFilesError);
  });
});

describe("folder discovery", () => {
  it("auto-scans ./dist when the repo root has no HTML and resolves root-relative images inside dist", async () => {
    const root = await makeTempDir("shipcard-root-");
    await fs.mkdir(path.join(root, "dist"), { recursive: true });
    await fs.writeFile(path.join(root, "dist", "og.png"), TINY_PNG);
    await fs.writeFile(
      path.join(root, "dist", "index.html"),
      `<html><head>
        <title>Built</title>
        <meta property="og:title" content="Built"/>
        <meta property="og:image" content="/og.png"/>
      </head></html>`,
    );
    await fs.writeFile(path.join(root, "README.md"), "# app");

    const report = await auditFolder(root);
    expect(report.pages.map((p) => p.path)).toEqual(["/index.html"]);
    expect(report.pages[0].source).toBe(path.join(root, "dist", "index.html"));
    expect(report.pages[0].image?.found).toBe(true);
  });

  it("finds robots.txt, sitemap.xml and llms.txt inside dist when auditing from project root", async () => {
    const root = await makeTempDir("shipcard-root-disc-");
    await fs.mkdir(path.join(root, "dist"), { recursive: true });
    await fs.writeFile(path.join(root, "dist", "index.html"), `<html><head><title>Acme</title></head></html>`);
    await fs.writeFile(
      path.join(root, "dist", "robots.txt"),
      "User-agent: *\nAllow: /\nSitemap: https://acme.dev/sitemap.xml\n",
    );
    await fs.writeFile(
      path.join(root, "dist", "llms.txt"),
      "# Acme\n\n> Boards for small teams.\n\n## Docs\n\n- [Home](https://acme.dev/)\n",
    );

    const report = await audit(root, { offline: true });
    expect(report.pages[0].path).toBe("/index.html");
    expect(report.discoverability?.robotsTxt.found).toBe(true);
    expect(report.discoverability?.sitemap.found).toBe(true);
    expect(report.discoverability?.llmsTxt.found).toBe(true);
  });

  it("gives a Next.js dev-server hint when .next exists without static export", async () => {
    const root = await makeTempDir("shipcard-next-no-export-");
    await fs.mkdir(path.join(root, ".next"), { recursive: true });
    await expect(auditFolder(root)).rejects.toThrow(/localhost:3000.*--site-url/);
  });

  it("auto-detects prerendered Next.js .next/server/app HTML and resolves assets from public/", async () => {
    const root = await makeTempDir("shipcard-next-prerender-");
    await fs.mkdir(path.join(root, ".next", "server", "app", "blog"), { recursive: true });
    await fs.mkdir(path.join(root, "public"), { recursive: true });
    await fs.writeFile(path.join(root, "next.config.mjs"), "export default {};\n");
    await fs.writeFile(path.join(root, "public", "og.png"), GOOD_PNG);
    await fs.writeFile(
      path.join(root, "public", "robots.txt"),
      "User-agent: *\nAllow: /\nSitemap: https://acme.dev/sitemap.xml\n",
    );
    await fs.writeFile(
      path.join(root, ".next", "server", "app", "_not-found.html"),
      `<!doctype html><html><head><title>404</title></head></html>`,
    );
    const nextHtml = `<!doctype html><html lang="en"><head>
      <title>Next.js App | Acme</title>
      <meta property="og:title" content="Next.js App | Acme" />
      <meta property="og:description" content="Prerendered App Router page checked directly from .next/server/app without static export." />
      <meta property="og:image" content="https://acme.dev/og.png" />
      <meta name="twitter:card" content="summary_large_image" />
      <link rel="canonical" href="https://acme.dev/" />
    </head><body></body></html>`;
    await fs.writeFile(path.join(root, ".next", "server", "app", "index.html"), nextHtml);
    await fs.writeFile(path.join(root, ".next", "server", "app", "blog", "post.html"), nextHtml);

    const report = await audit(root, { offline: true, siteUrl: "https://acme.dev" });
    expect(report.pages.map((p) => p.path)).toEqual(["/blog/post.html", "/index.html"]);
    expect(report.pages[0].image?.found).toBe(true);
    expect(report.pages[0].image?.width).toBe(1200);
    expect(report.discoverability?.robotsTxt.found).toBe(true);
  });

  describe("Next.js project with unrelated HTML files", () => {
    const page = (title: string) =>
      `<html><head><title>${title}</title><meta property="og:image" content="/card.png"/></head></html>`;

    async function makeNextProject(files: Record<string, string>): Promise<string> {
      const root = await makeTempDir("shipcard-next-stray-");
      const all: Record<string, string | Buffer> = {
        "public/card.png": GOOD_PNG,
        ".next/server/app/index.html": page("Home"),
        ...files,
      };
      for (const [rel, content] of Object.entries(all)) {
        await fs.mkdir(path.dirname(path.join(root, rel)), { recursive: true });
        await fs.writeFile(path.join(root, rel), content);
      }
      return root;
    }
    const nextPkg = { "package.json": JSON.stringify({ dependencies: { next: "15.0.0" } }) };

    it.each([
      ["public/verify.html", nextPkg],
      ["emails/welcome.html", nextPkg],
      ["public/verify.html", { "next.config.mjs": "export default {};" }],
    ])("still audits the prerendered pages when %s exists", async (stray, marker) => {
      const root = await makeNextProject({ ...marker, [stray]: page("Stray") });
      const report = await auditFolder(root, { offline: true });
      expect(report.pages.map((p) => p.path)).toEqual(["/index.html"]);
      expect(report.pages[0].source).toBe(path.join(root, ".next", "server", "app", "index.html"));
      expect(report.pages[0].image?.resolvedSource).toBe(path.join(root, "public", "card.png"));
      expect(report.pages[0].image?.found).toBe(true);
    });

    it("still prefers a static export", async () => {
      const root = await makeNextProject({ ...nextPkg, "out/index.html": page("Exported") });
      const report = await auditFolder(root, { offline: true });
      expect(report.pages.map((p) => p.source)).toEqual([path.join(root, "out", "index.html")]);
    });

    it("leaves out the error pages that Next.js makes itself", async () => {
      const bare = "<html><head><title>500: This page couldn't load</title></head></html>";
      const root = await makeNextProject({
        ...nextPkg,
        ".next/server/app/_global-error.html": bare,
        ".next/server/app/_not-found.html": bare,
        ".next/server/pages/404.html": bare,
        ".next/server/pages/500.html": bare,
      });
      for (const target of [root, path.join(root, ".next")]) {
        const report = await auditFolder(target, { offline: true });
        expect(report.pages.map((p) => p.path), target).toEqual(["/index.html"]);
      }
    });

    it("ignores an export from before the last build", async () => {
      const root = await makeNextProject({ ...nextPkg, "out/index.html": page("Old"), ".next/BUILD_ID": "abc" });
      const sources = async () => (await auditFolder(root, { offline: true })).pages.map((p) => p.source);
      const old = new Date(Date.now() - 60_000);
      await fs.utimes(path.join(root, "out", "index.html"), old, old);
      expect(await sources()).toEqual([path.join(root, ".next", "server", "app", "index.html")]);
      await fs.utimes(path.join(root, ".next", "BUILD_ID"), old, old);
      await fs.utimes(path.join(root, "out", "index.html"), new Date(), new Date());
      expect(await sources()).toEqual([path.join(root, "out", "index.html")]);
    });

    it("says so when every page is rendered on request, instead of checking a stray file", async () => {
      const root = await makeNextProject({ ...nextPkg, ".next/BUILD_ID": "abc", "public/verify.html": page("Verify") });
      await fs.rm(path.join(root, ".next", "server"), { recursive: true });
      await expect(auditFolder(root, { offline: true })).rejects.toThrow(/localhost:3000/);
    });

    it("reads what app/robots.ts and app/sitemap.ts return", async () => {
      const root = await makeNextProject({
        ...nextPkg,
        ".next/server/app/robots.txt.body": "User-Agent: *\nAllow: /\n\nSitemap: https://acme.dev/sitemap.xml\n",
        ".next/server/app/sitemap.xml.body": "<urlset><url><loc>https://acme.dev/</loc></url></urlset>",
      });
      const { discoverability } = await audit(root, { offline: true });
      expect(discoverability?.robotsTxt.found).toBe(true);
      expect(discoverability?.sitemap.location).toBe("https://acme.dev/sitemap.xml");
    });

    it("still audits public/ when it is passed explicitly", async () => {
      const root = await makeNextProject({ ...nextPkg, "public/verify.html": page("Verify") });
      const report = await auditFolder(path.join(root, "public"), { offline: true });
      expect(report.pages.map((p) => p.path)).toEqual(["/verify.html"]);
    });

    it("ignores a leftover .next folder when the project no longer uses Next.js", async () => {
      const root = await makeNextProject({ "package.json": "{}", "index.html": page("Current") });
      const report = await auditFolder(root, { offline: true });
      expect(report.pages.map((p) => p.source)).toEqual([path.join(root, "index.html")]);
    });
  });

  it("auto-descends into Nuxt .output/public from repo root", async () => {
    const root = await makeTempDir("shipcard-nuxt-");
    await fs.mkdir(path.join(root, ".output", "public"), { recursive: true });
    await fs.writeFile(path.join(root, ".output", "public", "og.png"), TINY_PNG);
    await fs.writeFile(
      path.join(root, ".output", "public", "index.html"),
      `<html><head>
        <title>Nuxt</title>
        <meta property="og:title" content="Nuxt"/>
        <meta property="og:image" content="/og.png"/>
      </head></html>`,
    );

    const report = await auditFolder(root);
    expect(report.pages.map((p) => p.path)).toEqual(["/index.html"]);
    expect(report.pages[0].source).toBe(path.join(root, ".output", "public", "index.html"));
    expect(report.pages[0].image?.found).toBe(true);
  });

  it("auto-descends into split builds even when scanning from repo root", async () => {
    const root = await makeTempDir("shipcard-root-split-");
    await fs.mkdir(path.join(root, "dist", "client"), { recursive: true });
    await fs.mkdir(path.join(root, "dist", "server"), { recursive: true });
    await fs.writeFile(path.join(root, "dist", "client", "og.png"), TINY_PNG);
    await fs.writeFile(
      path.join(root, "dist", "client", "index.html"),
      `<html><head>
        <title>Home</title>
        <meta property="og:title" content="Home"/>
        <meta property="og:image" content="/og.png"/>
      </head></html>`,
    );

    const report = await auditFolder(root);
    expect(report.pages.map((p) => p.path)).toEqual(["/index.html"]);
    expect(report.pages[0].image?.found).toBe(true);
  });

  it("skips .git and coverage noise", async () => {
    const dir = await makeTempDir("shipcard-noise-");
    await fs.mkdir(path.join(dir, ".git"), { recursive: true });
    await fs.mkdir(path.join(dir, "coverage"), { recursive: true });
    await fs.writeFile(path.join(dir, ".git", "x.html"), "<html></html>");
    await fs.writeFile(path.join(dir, "coverage", "x.html"), "<html></html>");
    await fs.writeFile(path.join(dir, "index.html"), "<html><head><title>Ok</title></head></html>");

    const report = await auditFolder(dir, { validateImages: false });
    expect(report.pages.map((p) => p.path)).toEqual(["/index.html"]);
  });

  it("scopes root-relative image resolution to a nested client/ build output", async () => {
    const root = await makeTempDir("shipcard-split-");
    await fs.mkdir(path.join(root, "dist", "client"), { recursive: true });
    await fs.mkdir(path.join(root, "dist", "server"), { recursive: true });
    await fs.writeFile(path.join(root, "dist", "client", "og.png"), TINY_PNG);
    await fs.writeFile(
      path.join(root, "dist", "client", "index.html"),
      `<html><head>
        <title>Home</title>
        <meta property="og:title" content="Home"/>
        <meta property="og:description" content="D"/>
        <meta property="og:image" content="/og.png"/>
        <meta name="twitter:card" content="summary_large_image"/>
        <link rel="canonical" href="https://example.com/"/>
      </head></html>`,
    );

    const report = await auditFolder(path.join(root, "dist"));
    expect(report.pages.map((p) => p.path)).toEqual(["/index.html"]);
    expect(report.pages[0].image?.found).toBe(true);
    expect(report.pages[0].warnings.some((w) => w.code === "og-image-not-found")).toBe(false);
  });

  it("diagnoses a wrong-root miss for split shapes it does not recognize by name", async () => {
    const root = await makeTempDir("shipcard-elsewhere-");
    await fs.mkdir(path.join(root, "weirdname", "img"), { recursive: true });
    await fs.writeFile(path.join(root, "weirdname", "img", "og.png"), TINY_PNG);
    await fs.writeFile(
      path.join(root, "weirdname", "index.html"),
      `<html><head>
        <title>Home</title>
        <meta property="og:title" content="Home"/>
        <meta property="og:description" content="D"/>
        <meta property="og:image" content="/img/og.png"/>
        <meta name="twitter:card" content="summary_large_image"/>
        <link rel="canonical" href="https://example.com/"/>
      </head></html>`,
    );

    const report = await auditFolder(root);
    const warning = report.pages[0].warnings.find((w) => w.code === "og-image-found-elsewhere");
    expect(warning).toBeDefined();
    expect(warning?.message).toContain("./weirdname/img/og.png");
  });
});

describe("--ignore patterns", () => {
  it("matches basenames, nested paths, and wildcards", () => {
    expect(matchesGlob("/404.html", "404.html")).toBe(true);
    expect(matchesGlob("/en/404.html", "404.html")).toBe(true);
    expect(matchesGlob("/google123abc.html", "google*.html")).toBe(true);
    expect(matchesGlob("/admin/users/index.html", "/admin/**")).toBe(true);
    expect(matchesGlob("/admin/index.html", "admin/**")).toBe(true);
    expect(matchesGlob("/blog/2026/draft.html", "/blog/*/draft.html")).toBe(true);
    expect(matchesGlob("/blog/a/b/draft.html", "/blog/*/draft.html")).toBe(false);
    expect(matchesGlob("/index.html", "404.html")).toBe(false);
  });

  it("skips ignored files and redirect stubs in auditFolder", async () => {
    const dir = await makeTempDir("shipcard-ignore-");
    await fs.mkdir(path.join(dir, "admin"), { recursive: true });
    await fs.writeFile(path.join(dir, "og.png"), GOOD_PNG);
    await fs.writeFile(
      path.join(dir, "index.html"),
      `<html><head>
        <title>Example: project boards for small teams</title>
        <meta name="description" content="Example keeps client work, tasks and updates in one shared board for small teams." />
        <meta property="og:title" content="Example: project boards for small teams" />
        <meta property="og:description" content="Example keeps client work, tasks and updates in one shared board for small teams." />
        <meta property="og:image" content="https://example.com/og.png" />
        <meta name="twitter:card" content="summary_large_image" />
        <link rel="canonical" href="https://example.com/" />
      </head></html>`,
    );
    await fs.writeFile(path.join(dir, "404.html"), `<html><head><title>404</title></head></html>`);
    await fs.writeFile(path.join(dir, "admin", "secret.html"), `<html><head></head></html>`);
    await fs.writeFile(
      path.join(dir, "old.html"),
      `<html><head><meta http-equiv="refresh" content="0;url=/new"></head></html>`,
    );

    const report = await auditFolder(dir, {
      offline: true,
      ignore: ["404.html", "/admin/**"],
    });
    expect(report.pages.map((p) => p.path)).toEqual(["/index.html"]);
    expect(report.summary.score).toBe(100);
    expect(report.summary.skipped).toBe(3);
    expect(report.skipped).toEqual([
      { path: "/404.html", reason: "ignored" },
      { path: "/admin/secret.html", reason: "ignored" },
      { path: "/old.html", reason: "redirect" },
    ]);

    const withRedirects = await auditFolder(dir, {
      offline: true,
      ignore: ["404.html", "/admin/**"],
      includeRedirects: true,
    });
    expect(withRedirects.pages.map((p) => p.path)).toEqual(["/index.html", "/old.html"]);
  });
});

describe("local URL warnings", () => {
  it("flags relative og:url, canonical, and localhost og:image", async () => {
    const dir = await makeTempDir("shipcard-rel-");
    await fs.writeFile(
      path.join(dir, "index.html"),
      `<html><head>
        <title>T</title>
        <meta property="og:title" content="T"/>
        <meta property="og:url" content="/page"/>
        <meta property="og:image" content="http://localhost:3000/og.png"/>
        <link rel="canonical" href="/page"/>
      </head></html>`,
    );
    const report = await audit(dir, { offline: true });
    const codes = report.pages[0].warnings.map((w) => w.code);
    expect(codes).toContain("og-url-relative");
    expect(codes).toContain("canonical-relative");
    expect(codes).toContain("og-image-localhost");
  });

  it("flags placeholder domains (your-site.com) and bracketed URLs", async () => {
    const dir = await makeTempDir("shipcard-placeholder-url-");
    await fs.writeFile(
      path.join(dir, "index.html"),
      `<html><head>
        <title>Acme: project boards for small teams</title>
        <meta property="og:title" content="Acme: project boards for small teams"/>
        <meta property="og:description" content="Acme keeps client work, tasks and updates in one shared board for small teams."/>
        <meta property="og:image" content="https://your-site.com/og.png"/>
        <meta name="twitter:card" content="summary_large_image"/>
        <link rel="canonical" href="https://[your-domain.com]/"/>
      </head></html>`,
    );
    const report = await audit(dir, { offline: true });
    const page = report.pages[0];
    expect(page.warnings.some((w) => w.code === "placeholder-url")).toBe(true);
    expect(page.checks.find((c) => c.id === "production-urls")?.passed).toBe(false);
  });

  it("detects empty client-rendered SPA shells without false positives", async () => {
    const dir = await makeTempDir("shipcard-spa-");
    await fs.writeFile(
      path.join(dir, "index.html"),
      `<!doctype html><html><head><title>Vite App</title></head><body><div id="root"></div><script type="module" src="/src/main.tsx"></script></body></html>`,
    );
    const report = await audit(dir, { offline: true });
    expect(report.pages[0].warnings.some((w) => w.code === "spa-client-only-shell")).toBe(true);
  });
});

describe("noindex pages", () => {
  const indexHtml = `<!doctype html><html lang="en"><head>
    <title>Example: project boards for small teams</title>
    <meta property="og:title" content="Example: project boards for small teams" />
    <meta property="og:description" content="Example keeps client work, tasks and updates in one shared board for small teams." />
    <meta property="og:image" content="https://example.com/og.png" />
    <meta name="twitter:card" content="summary_large_image" />
    <link rel="canonical" href="https://example.com/" />
  </head><body><main>Home</main></body></html>`;

  const notFoundHtml = `<!doctype html><html lang="en"><head>
    <title>404</title>
    <meta name="robots" content="noindex" />
  </head><body><h1>Not found</h1></body></html>`;

  it("excludes noindex pages without card tags from card issues, canonical fixes, and summary scores", async () => {
    const baseDir = await makeTempDir("shipcard-noindex-base-");
    await fs.writeFile(path.join(baseDir, "index.html"), indexHtml);
    await fs.writeFile(path.join(baseDir, "og.png"), GOOD_PNG);
    const baseline = await audit(baseDir, { offline: true, discovery: true });

    const withNoindexDir = await makeTempDir("shipcard-noindex-with-");
    await fs.writeFile(path.join(withNoindexDir, "index.html"), indexHtml);
    await fs.writeFile(path.join(withNoindexDir, "404.html"), notFoundHtml);
    await fs.writeFile(path.join(withNoindexDir, "og.png"), GOOD_PNG);
    const report = await audit(withNoindexDir, { offline: true, discovery: true });

    // Summary scores and page counts match the same site without 404.html.
    expect(report.summary.score).toBe(baseline.summary.score);
    expect(report.summary.minScore).toBe(baseline.summary.minScore);
    expect(report.summary.coverage).toBe(baseline.summary.coverage);
    expect(report.summary.pagesScanned).toBe(baseline.summary.pagesScanned);
    expect(report.summary.passed).toBe(baseline.summary.passed);
    expect(report.summary.warnings).toBe(baseline.summary.warnings);
    expect(report.summary.failed).toBe(baseline.summary.failed);
    expect(report.summary.notScored).toBe(1);

    const errPage = report.pages.find((p) => p.path === "/404.html")!;
    expect(errPage.notScored).toBe("noindex");
    expect(errPage.warnings.some((w) => w.code === "meta-robots-noindex")).toBe(true);
    expect(errPage.warnings.some((w) => w.code.startsWith("missing-"))).toBe(false);
    expect(errPage.warnings.some((w) => w.code === "title-length" || w.code === "title-placeholder")).toBe(false);
    expect(fixesForPage(errPage, report)).toEqual([]);

    const brief = toBriefReport(report);
    const briefErr = brief.pages.find((p) => p.path === "/404.html")!;
    expect(briefErr.notScored).toBe("noindex");
    expect(briefErr.issues.map((i) => i.code)).toEqual(["meta-robots-noindex"]);
    expect(briefErr.fixes).toEqual([]);

    const terminal = renderTerminal(report, { color: false });
    expect(terminal).toContain("Not scored (noindex)");
  });

  it("still checks tags that are present on a noindex page, such as a broken og:image", async () => {
    const dir = await makeTempDir("shipcard-noindex-broken-img-");
    await fs.writeFile(path.join(dir, "index.html"), indexHtml);
    await fs.writeFile(path.join(dir, "og.png"), GOOD_PNG);
    await fs.writeFile(
      path.join(dir, "thank-you.html"),
      `<!doctype html><html lang="en"><head>
        <title>Thank you</title>
        <meta name="robots" content="none" />
        <meta property="og:image" content="./missing.png" />
      </head></html>`,
    );

    const report = await audit(dir, { offline: true });
    const ty = report.pages.find((p) => p.path === "/thank-you.html")!;
    expect(ty.notScored).toBe("noindex");
    expect(ty.warnings.some((w) => w.code === "meta-robots-noindex")).toBe(true);
    expect(ty.warnings.some((w) => w.code === "og-image-not-found")).toBe(true);
    expect(ty.warnings.some((w) => w.code === "missing-canonical")).toBe(false);
    expect(fixesForPage(ty, report).some((f) => f.id === "fix-og-image-unreachable")).toBe(true);
  });
});

describe("bot User-Agent simulation (--as) and X-Robots-Tag", () => {
  it("sends the simulated bot User-Agent on URL, image, and discovery fetches and reports WAF blocks clearly", async () => {
    const seenAgents: Array<{ url: string; ua: string | null }> = [];
    const html = `<!doctype html><html lang="en"><head>
      <title>Bot Simulation Test</title>
      <meta property="og:title" content="Bot Simulation Test" />
      <meta property="og:description" content="Testing live crawler simulation and User-Agent headers across fetches." />
      <meta property="og:image" content="https://acme.example/og.png" />
      <meta name="twitter:card" content="summary_large_image" />
    </head><body></body></html>`;

    const fetchStub = (async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      const ua = new Headers(init?.headers).get("user-agent");
      seenAgents.push({ url, ua });
      if (url === "https://acme.example/") {
        return new Response(html, { status: 200, headers: { "content-type": "text/html" } });
      }
      if (url === "https://acme.example/og.png") {
        return new Response(GOOD_PNG, { status: 200, headers: { "content-type": "image/png" } });
      }
      return new Response("Not Found", { status: 404 });
    }) as typeof fetch;

    const report = await audit("https://acme.example/", { as: "linkedin", fetchImpl: fetchStub });
    expect(report.pages[0].image?.found).toBe(true);
    expect(seenAgents.length).toBeGreaterThanOrEqual(3);
    for (const entry of seenAgents) {
      expect(entry.ua).toContain("LinkedInBot");
    }

    const blockedFetch = (async (_input: string | URL, init?: RequestInit) => {
      const ua = new Headers(init?.headers).get("user-agent") ?? "";
      if (ua.includes("LinkedInBot")) {
        return new Response("Forbidden", { status: 403 });
      }
      return new Response(html, { status: 200, headers: { "content-type": "text/html" } });
    }) as typeof fetch;

    await expect(
      audit("https://acme.example/", { as: "linkedin", fetchImpl: blockedFetch }),
    ).rejects.toThrow(/HTTP 403.*LinkedInBot.*WAF/);
  });

  describe("sites that send card tags only to link checkers", () => {
    const plain = `<!doctype html><html lang="en"><head><title>Clips</title></head><body>Clips</body></html>`;
    const tagged = `<!doctype html><html><head><title>Clips</title><meta property="og:title" content="Clips for you"><meta property="og:image" content="https://clips.example/og.png"></head></html>`;
    const stub = (forApps: () => Response) => {
      const agents: string[] = [];
      const fetchImpl = (async (input: string | URL, init?: RequestInit) => {
        const url = String(input);
        const headers = { "content-type": "text/html" };
        if (url.endsWith("sitemap.xml")) {
          const urls = ["a", "b", "c"].map((p) => `<url><loc>https://clips.example/${p}</loc></url>`).join("");
          return new Response(`<urlset>${urls}</urlset>`, { headers: { "content-type": "application/xml" } });
        }
        if (url.endsWith("og.png")) return new Response(GOOD_PNG, { headers: { "content-type": "image/png" } });
        if (/robots|llms/.test(url)) return new Response("", { status: 404 });
        const ua = new Headers(init?.headers).get("user-agent") ?? "";
        agents.push(ua);
        return ua.startsWith("WhatsApp/") ? forApps() : new Response(plain, { headers });
      }) as typeof fetch;
      return { fetchImpl, agents };
    };
    const html = (body: string) => () => new Response(body, { headers: { "content-type": "text/html" } });

    it("uses the tags link checkers get and says so", async () => {
      const { fetchImpl } = stub(html(tagged));
      const page = (await audit("https://clips.example/", { fetchImpl })).pages[0];
      const codes = page.warnings.map((w) => w.code);
      expect(page.image?.found).toBe(true);
      expect(page.meta.title).toBe("Clips for you");
      expect(codes).toContain("tags-only-for-some-apps");
      expect(codes).not.toContain("missing-og-image");
      expect(codes).not.toContain("html-lang-missing"); // search checks still read the ordinary page
    });

    it("keeps the first answer when link checkers get no tags or are refused", async () => {
      for (const forApps of [html(plain), () => new Response("no", { status: 403 })]) {
        const { fetchImpl, agents } = stub(forApps);
        const codes = (await audit("https://clips.example/", { fetchImpl })).pages[0].warnings.map((w) => w.code);
        expect(agents).toHaveLength(2);
        expect(codes).toContain("missing-og-image");
        expect(codes).not.toContain("tags-only-for-some-apps");
      }
    });

    it("does not ask twice when a crawler was chosen with --as", async () => {
      const { fetchImpl, agents } = stub(html(tagged));
      await audit("https://clips.example/", { as: "slack", fetchImpl });
      expect(agents).toHaveLength(1);
    });

    it("covers sitemaps, and stops retrying once a retry finds nothing", async () => {
      const yes = stub(html(tagged));
      const report = await audit("https://clips.example/sitemap.xml", { sitemap: true, concurrency: 1, fetchImpl: yes.fetchImpl });
      expect(report.pages.every((p) => p.image?.found)).toBe(true);
      const no = stub(html(plain));
      await audit("https://clips.example/sitemap.xml", { sitemap: true, concurrency: 1, fetchImpl: no.fetchImpl });
      expect(no.agents.filter((a) => a.startsWith("WhatsApp/"))).toHaveLength(1);
    });
  });

  it("reads X-Robots-Tag response headers on URL and sitemap audits", async () => {
    const html = `<!doctype html><html lang="en"><head><title>Preview Deploy</title></head><body></body></html>`;
    const urlFetch = (async () =>
      new Response(html, {
        status: 200,
        headers: {
          "content-type": "text/html",
          "x-robots-tag": "noindex, nosnippet",
        },
      })) as typeof fetch;

    const urlReport = await audit("https://preview.acme.example/", {
      discovery: true,
      offline: true,
      validateImages: false,
      fetchImpl: urlFetch,
    });
    const page = urlReport.pages[0];
    expect(page.signals?.robots).toEqual(expect.arrayContaining(["noindex", "nosnippet"]));
    expect(page.warnings.map((w) => w.code)).toEqual(
      expect.arrayContaining(["x-robots-tag-noindex", "x-robots-tag-nosnippet"]),
    );
    expect(page.warnings.some((w) => w.code === "missing-og-image")).toBe(false);

    // On sitemap audits, X-Robots-Tag: noindex excludes the page from summary scoring just like meta robots
    const sitemapFetch = (async (input: string | URL) => {
      const u = String(input);
      if (u.endsWith("sitemap.xml")) {
        return new Response(
          `<urlset><url><loc>https://acme.example/</loc></url><url><loc>https://acme.example/draft</loc></url></urlset>`,
          { status: 200, headers: { "content-type": "application/xml" } },
        );
      }
      if (u.endsWith("/draft")) {
        return new Response(html, {
          status: 200,
          headers: { "content-type": "text/html", "x-robots-tag": "noindex" },
        });
      }
      return new Response(
        `<!doctype html><html lang="en"><head>
          <title>Acme Home Page</title>
          <meta property="og:title" content="Acme Home Page" />
          <meta property="og:description" content="Acme builds fast tools for teams that ship to production every day." />
          <meta property="og:image" content="https://acme.example/og.png" />
          <meta name="twitter:card" content="summary_large_image" />
        </head><body></body></html>`,
        { status: 200, headers: { "content-type": "text/html" } },
      );
    }) as typeof fetch;

    const smReport = await audit("https://acme.example/sitemap.xml", {
      discovery: true,
      offline: true,
      validateImages: false,
      fetchImpl: sitemapFetch,
    });
    expect(smReport.summary.notScored).toBe(1);
    const draft = smReport.pages.find((p) => p.path === "https://acme.example/draft")!;
    expect(draft.notScored).toBe("noindex");
    expect(draft.warnings.some((w) => w.code === "x-robots-tag-noindex")).toBe(true);
  });
});
