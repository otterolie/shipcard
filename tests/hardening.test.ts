import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  applyFixes,
  assessImage,
  audit,
  auditFolder,
  auditHtml,
  auditSitemap,
  checkSite,
  compareReports,
  detectFramework,
  extractMetaWithStats,
  generateLlmsTxt,
  generateOgImage,
  handleMcpMessage,
  inferSiteUrlFromProject,
  initAgentSetup,
  isAllowed,
  llmsTxtProblems,
  lookupCode,
  pageUrlPath,
  parseRobotsTxt,
  parseSitemapXml,
  parseXRobotsTag,
  platformPreviews,
  renderOgImageSvg,
  renderPrComment,
  renderPreviewHtml,
  renderSarif,
  resolveBotUserAgent,
  scorePage,
  validateImage,
} from "../src/index.js";
import { discoveryTargetFile } from "../src/frameworks/detect.js";
import { isPlaceholderText } from "../src/meta/content.js";
import { mapWithConcurrency } from "../src/util/concurrency.js";
import { isIgnoredPath } from "../src/util/glob.js";
import { truncate } from "../src/util/text.js";
import { isLocalhostUrl, isPlaceholderUrl } from "../src/util/url.js";
import { shipcardAstro } from "../src/integrations/astro.js";
import { shipcardVite } from "../src/integrations/vite.js";
import { cleanupTempDirs, CLI_PATH, execFileAsync, fakePng, GOOD_PNG, makeTempDir } from "./helpers.js";

afterEach(cleanupTempDirs);

/** Minimal valid JPEG (600x1200 raw SOF0) carrying EXIF Orientation = 6 (90° CW -> displayed 1200x600). */
function jpegWithExifOrientation6(rawWidth: number, rawHeight: number): Buffer {
  // TIFF little-endian header + 1 IFD entry: tag 0x0112 (Orientation), type SHORT (3), count 1, value 6
  const tiff = Buffer.from([
    0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00,
    0x01, 0x00,
    0x12, 0x01, 0x03, 0x00, 0x01, 0x00, 0x00, 0x00, 0x06, 0x00, 0x00, 0x00,
    0x00, 0x00, 0x00, 0x00,
  ]);
  const exifPayload = Buffer.concat([Buffer.from("Exif\0\0", "ascii"), tiff]);
  const app1 = Buffer.alloc(4 + exifPayload.length);
  app1[0] = 0xff;
  app1[1] = 0xe1;
  app1.writeUInt16BE(exifPayload.length + 2, 2);
  exifPayload.copy(app1, 4);

  const sof0 = Buffer.alloc(13);
  sof0[0] = 0xff;
  sof0[1] = 0xc0;
  sof0.writeUInt16BE(11, 2);
  sof0[4] = 8; // precision
  sof0.writeUInt16BE(rawHeight, 5);
  sof0.writeUInt16BE(rawWidth, 7);
  sof0[9] = 1; // components
  sof0[10] = 1;
  sof0[11] = 0x11;
  sof0[12] = 0;

  return Buffer.concat([Buffer.from([0xff, 0xd8]), app1, sof0, Buffer.from([0xff, 0xd9])]);
}

/** Minimal valid 1200x630 BMP header (unsupported by social crawlers). */
function fakeBmp(width: number, height: number): Buffer {
  const buf = Buffer.alloc(54);
  buf.write("BM", 0, "ascii");
  buf.writeUInt32LE(54, 2);
  buf.writeUInt32LE(54, 10);
  buf.writeUInt32LE(40, 14);
  buf.writeInt32LE(width, 18);
  buf.writeInt32LE(height, 22);
  buf.writeUInt16LE(1, 26);
  buf.writeUInt16LE(24, 28);
  return buf;
}

describe("hardening: security & containment", () => {
  it("blocks path traversal, symlink escapes, stdin local reads, and non-http schemes", async () => {
    const outer = await makeTempDir("shipcard-outer-");
    const siteDir = path.join(outer, "site");
    await fs.mkdir(siteDir, { recursive: true });
    const secretImg = path.join(outer, "secret.png");
    await fs.writeFile(secretImg, GOOD_PNG);
    await fs.symlink(secretImg, path.join(siteDir, "escape.png"));

    const traversal = await validateImage("../secret.png", { baseDir: siteDir });
    expect(traversal.found).toBe(false);
    expect(traversal.warnings.some((w) => w.code === "og-image-not-found")).toBe(true);

    const symlinkEscape = await validateImage("./escape.png", { baseDir: siteDir });
    expect(symlinkEscape.found).toBe(false);
    expect(symlinkEscape.warnings.some((w) => w.code === "og-image-not-found")).toBe(true);

    const stdinRead = await validateImage(secretImg, {});
    expect(stdinRead.found).toBe(false);

    const fileScheme = await validateImage(`file://${secretImg}`, { baseDir: siteDir });
    expect(fileScheme.found).toBe(false);
  });

  it("never embeds unverified local files under --no-images and blocks dangerous preview URL schemes", async () => {
    const dir = await makeTempDir("shipcard-preview-sec-");
    await fs.writeFile(path.join(dir, "og.png"), GOOD_PNG);
    const html = `<!doctype html><html lang="en"><head>
      <title>Test</title>
      <meta property="og:title" content="Test Page Title" />
      <meta property="og:image" content="${path.join(dir, "og.png")}" />
      <meta name="twitter:image" content="javascript:alert(1)" />
    </head><body></body></html>`;
    const report = await audit(dir, { validateImages: false, offline: true }).catch(async () => {
      await fs.writeFile(path.join(dir, "index.html"), html);
      return audit(dir, { validateImages: false, offline: true });
    });

    const preview = renderPreviewHtml(report, { embedLocalImages: true });
    expect(preview).not.toContain("data:image/png;base64");
    expect(preview).not.toContain("javascript:alert(1)");
  });

  it("sanitizes Markdown/HTML injection in PR comments and adds SARIF region + POSIX URIs", async () => {
    const dir = await makeTempDir("shipcard-ci-sec-");
    await fs.writeFile(path.join(dir, "og.png"), GOOD_PNG);
    await fs.writeFile(
      path.join(dir, "index.html"),
      `<!doctype html><html lang="en"><head>
        <title>Safe</title>
        <meta property="og:title" content="Safe Title Here" />
        <meta property="og:description" content="A reasonable description with enough length to pass cleanly." />
        <meta property="og:image" content="https://example.com/og.png?a=1)![x](https://evil.test" />
      </head><body></body></html>`,
    );
    const report = await audit(dir, { offline: true });
    const md = renderPrComment(report, { previewUrl: "javascript:alert(1)" });
    expect(md).not.toContain("javascript:alert(1)");
    expect(md).not.toContain(")![x](");

    const sarif = renderSarif(report);
    const firstLoc = sarif.runs[0]?.results[0]?.locations[0]?.physicalLocation;
    expect(firstLoc?.region?.startLine).toBe(1);
    expect(firstLoc?.artifactLocation.uri).not.toContain("\\");
  });

  it("rejects header injection in --as and prototype properties in lookupCode", () => {
    expect(() => resolveBotUserAgent("MyBot/1.0\r\nX-Injected: yes")).toThrow(/newline or null/i);
    expect(lookupCode("constructor").exact).toBeNull();
    expect(lookupCode("toString").exact).toBeNull();
  });
});

describe("hardening: linear-time algorithmic guards & concurrency", () => {
  it("handles pathological wildcards in robots.txt, llms.txt, and globs in milliseconds", () => {
    const t0 = performance.now();
    const evilRobots = parseRobotsTxt(`User-agent: *\nDisallow: ${"/*".repeat(30)}z$\n`);
    expect(isAllowed(evilRobots, "Googlebot", "/a".repeat(30))).toBe(true);

    const evilLlms = "# Title\n> Summary\n" + "[".repeat(4000) + "a";
    expect(llmsTxtProblems(evilLlms)).toContain("has no [name](url) links");

    expect(isIgnoredPath("/a/b/c/d/e/f/g/h/i/j/k/l/m/n/o", ["/**/**/**/**/**/****z"])).toBe(false);
    expect(performance.now() - t0).toBeLessThan(250);
  });

  it("guards mapWithConcurrency against NaN and non-positive limits", async () => {
    expect(await mapWithConcurrency([1, 2, 3], Number.NaN, async (n) => n * 2)).toEqual([2, 4, 6]);
    expect(await mapWithConcurrency([1, 2, 3], 0, async (n) => n * 2)).toEqual([2, 4, 6]);
  });
});

describe("hardening: core engine extraction, images, and scoring", () => {
  it("handles GPTBot meta noindex, dual-attribute meta, <template>, <noscript> refresh, MIME params, and twitter:image:src", async () => {
    const html = `<!doctype html><html lang="en"><head>
      <title>Multi
        Line   Title</title>
      <meta name="GPTBot" content="noindex" />
      <meta name="description" property="og:description" content="Dual  attribute
        description for social cards and search." />
      <meta name="twitter:image:src" content="https://acme.example/card.png" />
      <script type="application/ld+json; charset=utf-8">{"@context":"https://schema.org","@type":"WebSite"}</script>
      <noscript><meta http-equiv="refresh" content="0;url=https://acme.example/nojs" /></noscript>
      <meta http-equiv="refresh" content="60;url=https://acme.example/reload" />
      <template><meta property="og:title" content="TEMPLATE NOISE" /><title>Wrong</title></template>
    </head><body></body></html>`;

    const extracted = extractMetaWithStats(html);
    expect(extracted.meta.raw.titleTag).toBe("Multi Line Title");
    expect(extracted.meta.raw.metaDescription).toBe("Dual attribute description for social cards and search.");
    expect(extracted.meta.raw.openGraph["description"]?.[0]).toBe(
      "Dual attribute description for social cards and search.",
    );
    expect(extracted.meta.twitterImage).toBe("https://acme.example/card.png");
    expect(extracted.meta.image).toBe("https://acme.example/card.png");
    expect(extracted.signals.robots).toEqual([]);
    expect(extracted.signals.jsonLd).toHaveLength(1);
    expect(extracted.isRedirect).toBe(false);

    const page = await auditHtml(html, { source: "test", path: "/", validateImages: false });
    expect(page.notScored).toBeUndefined();
    expect(page.signals?.structuredData).toEqual(["WebSite"]);
  });

  it("does not flag bracketed prefixes/suffixes as template placeholders", () => {
    expect(isPlaceholderText("[2026] Migrating to Postgres [Part 2]")).toBe(false);
    expect(isPlaceholderText("[Page title]")).toBe(true);
  });

  it("handles EXIF orientation swap, uppercase Content-Type, BMP rejection, HTTP 206 /* retry, and standalone assessImage", async () => {
    const dir = await makeTempDir("shipcard-img-hard-");
    const rotatedPath = path.join(dir, "rotated.jpg");
    await fs.writeFile(rotatedPath, jpegWithExifOrientation6(630, 1200));
    const rotated = await assessImage(rotatedPath);
    expect(rotated.found).toBe(true);
    expect(rotated.width).toBe(1200);
    expect(rotated.height).toBe(630);
    expect(rotated.meetsRecommended).toBe(true);
    expect(rotated.warnings.some((w) => w.code === "og-image-relative")).toBe(false);

    const tallPath = path.join(dir, "tall.png");
    await fs.writeFile(tallPath, fakePng(1200, 1800));
    const tall = await assessImage(tallPath);
    expect(tall.meetsRecommended).toBe(false);

    const bmpPath = path.join(dir, "card.bmp");
    await fs.writeFile(bmpPath, fakeBmp(1200, 630));
    const bmp = await validateImage("./card.bmp", { baseDir: dir });
    expect(bmp.warnings.some((w) => w.code === "og-image-unreadable")).toBe(true);

    let calls = 0;
    const rangeWildcardFetch = async (_input: string | URL | Request, init?: RequestInit) => {
      calls++;
      const headers = new Headers(init?.headers);
      if (headers.get("range")) {
        return new Response(new Uint8Array(GOOD_PNG), {
          status: 206,
          headers: { "content-type": "Image/PNG", "content-range": "bytes 0-65535/*" },
        });
      }
      return new Response(new Uint8Array(GOOD_PNG), {
        status: 200,
        headers: { "content-type": "Image/PNG" },
      });
    };
    const fetched = await validateImage("https://cdn.example.com/card.png", {
      fetchImpl: rangeWildcardFetch as typeof fetch,
    });
    expect(calls).toBe(2); // 206 with /* total retried full fetch
    expect(fetched.contentType).toBe("image/png");
    expect(fetched.warnings.some((w) => w.code === "og-image-bad-content-type")).toBe(false);
  });

  it("handles IPv6 localhost, protocol-relative/HTTP production-urls, unchecked platform previews, and emoji truncation", async () => {
    expect(isLocalhostUrl("http://[::1]:3000/")).toBe(true);
    expect(isPlaceholderUrl("http://[::1]:3000/")).toBe(false);

    const { meta } = extractMetaWithStats(`<!doctype html><html><head>
      <meta property="og:title" content="🚀🎉🔥✨ Launch Day Celebration" />
      <meta property="og:image" content="//cdn.example.com/og.png" />
      <meta name="twitter:card" content="summary_large_image" />
    </head></html>`);
    const scored = scorePage(meta, null, { imagesSkipped: true });
    expect(scored.checks.find((c) => c.id === "production-urls")?.passed).toBe(false);

    const previews = platformPreviews(meta, null, undefined);
    const metaPrev = previews.find((p) => p.platform === "meta")!;
    const liPrev = previews.find((p) => p.platform === "linkedin")!;
    expect(metaPrev.warnings.some((w) => w.code === "meta-image-small-card")).toBe(false);
    expect(liPrev.warnings.some((w) => w.code === "linkedin-image-too-small")).toBe(false);

    const cut = truncate("🚀🎉🔥✨", 3);
    expect(cut).toBe("🚀🎉…");
    expect(/[\uD800-\uDFFF]/.test(cut.replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, ""))).toBe(false);
  });
});

describe("hardening: discovery, auditors, frameworks, fixes & generators", () => {
  it("handles robots.txt bare CR, Crawl-delay separation, X-Robots-Tag dates, and robots-blocks-all precision", async () => {
    const robots = parseRobotsTxt("User-agent: Googlebot\rCrawl-delay: 5\rUser-agent: GPTBot\rDisallow: /\r");
    expect(isAllowed(robots, "Googlebot", "/")).toBe(true);
    expect(isAllowed(robots, "GPTBot", "/")).toBe(false);

    expect(
      parseXRobotsTag("unavailable_after: Thu, 25 Jun 2026 15:00:00 GMT, noindex"),
    ).toEqual(["unavailable_after", "noindex"]);

    const rootOnly = await checkSite(
      async (p) => (p === "/robots.txt" ? "User-agent: *\nDisallow: /$\n" : null),
      "https://acme.example",
    );
    expect(rootOnly.warnings.some((w) => w.code === "robots-blocks-all")).toBe(false);

    const withAllow = await checkSite(
      async (p) => (p === "/robots.txt" ? "User-agent: *\nDisallow: /\nAllow: /public/\n" : null),
      "https://acme.example",
    );
    expect(withAllow.warnings.some((w) => w.code === "robots-blocks-all")).toBe(false);

    expect(pageUrlPath("https://acme.example/search?page=2")).toBe("/search?page=2");
  });

  it("prefers dist/ over Vite root index.html and distinguishes Vite + react-router from Remix", async () => {
    const root = await makeTempDir("shipcard-vite-rr-");
    await fs.mkdir(path.join(root, "dist"), { recursive: true });
    await fs.writeFile(path.join(root, "vite.config.ts"), "export default {};");
    await fs.writeFile(
      path.join(root, "package.json"),
      JSON.stringify({ dependencies: { react: "^19", "react-router": "^7" } }),
    );
    await fs.writeFile(path.join(root, "index.html"), "<html><head><title>Source Template</title></head></html>");
    await fs.writeFile(
      path.join(root, "dist", "index.html"),
      '<html><head><title>Built App</title><meta property="og:title" content="Built App" /></head></html>',
    );

    const fw = await detectFramework(root);
    expect(fw?.id).toBe("vite");

    const report = await auditFolder(root, { validateImages: false });
    expect(report.pages).toHaveLength(1);
    expect(report.pages[0].meta.title).toBe("Built App");

    // Next.js src/app discoveryTargetFile + astro comment stripping
    const nextRoot = await makeTempDir("shipcard-next-srcapp-");
    await fs.mkdir(path.join(nextRoot, "src", "app"), { recursive: true });
    await fs.writeFile(path.join(nextRoot, "next.config.mjs"), "export default {};");
    const nextFw = await detectFramework(nextRoot);
    expect(discoveryTargetFile("robots-txt-missing", nextFw)).toBe("src/app/robots.ts");

    const astroRoot = await makeTempDir("shipcard-astro-comment-");
    await fs.writeFile(
      path.join(astroRoot, "astro.config.mjs"),
      `// site: "https://old-staging.example"\nexport default { site: "https://real.example" };\n`,
    );
    expect(await inferSiteUrlFromProject(astroRoot)).toBe("https://real.example");
  });

  it("ignores <image:loc> in sitemaps, deduplicates redirected final URLs, and applies overrides on URLs", async () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
      <urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
              xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
        <url>
          <loc>https://acme.example/a</loc>
          <image:image><image:loc>https://acme.example/photo.jpg</image:loc></image:image>
        </url>
        <url><loc>https://acme.example/a-redirect</loc></url>
      </urlset>`;
    const parsed = parseSitemapXml(xml);
    expect(parsed.urls).toEqual(["https://acme.example/a", "https://acme.example/a-redirect"]);

    const fetchStub = async (input: string | URL | Request) => {
      const url = String(input);
      if (url.endsWith("sitemap.xml")) {
        return new Response(xml, { status: 200, headers: { "content-type": "application/xml" } });
      }
      const res = new Response(
        '<!doctype html><html lang="en"><head><title>Page A</title><meta property="og:title" content="Page A Title Here" /></head><body></body></html>',
        { status: 200, headers: { "content-type": "text/html" } },
      );
      Object.defineProperty(res, "url", { value: "https://acme.example/a" });
      return res;
    };

    const sm = await auditSitemap("https://acme.example/sitemap.xml", {
      validateImages: false,
      discovery: false,
      fetchImpl: fetchStub as typeof fetch,
    });
    expect(sm.pages).toHaveLength(1);

    const urlReport = await audit("https://acme.example/legal/terms", {
      validateImages: false,
      discovery: false,
      overrides: [{ files: ["/legal/**"], suppress: ["missing-canonical"] }],
      fetchImpl: (async () =>
        new Response('<!doctype html><html lang="en"><head><title>Terms</title></head><body></body></html>', {
          status: 200,
          headers: { "content-type": "text/html" },
        })) as typeof fetch,
    });
    expect(urlReport.pages[0].warnings.some((w) => w.code === "missing-canonical")).toBe(false);
  });

  it("protects applyFixes against unclosed <title> and omitted </head>, catches siteWarnings in compareReports, and preserves subpaths in generators", async () => {
    const unclosed = "<html><head><title>Oops<body><p>Keep me!</p></body></html>";
    const fixedUnclosed = applyFixes(unclosed, '<title>Fixed</title>\n<meta name="twitter:card" content="summary_large_image" />');
    expect(fixedUnclosed).toContain("<p>Keep me!</p>");
    expect((fixedUnclosed.match(/<head>/gi) ?? []).length).toBe(1);

    expect(() => compareReports({} as never, {} as never)).toThrow(/Invalid shipcard report/);

    const base = {
      summary: { score: 100, minScore: 100, coverage: 100, pagesScanned: 2, passed: 2, warnings: 0, failed: 0 },
      pages: [
        { path: "/a", score: 100, status: "pass" as const, warnings: [] },
        { path: "/b", score: 100, status: "pass" as const, warnings: [] },
      ],
      siteWarnings: [],
    };
    const next = {
      ...base,
      siteWarnings: [
        { code: "duplicate-site-title" as const, severity: "warning" as const, message: "2 pages share title" },
      ],
    };
    const diff = compareReports(base, next);
    expect(diff.newIssues.some((i) => i.code === "duplicate-site-title")).toBe(true);

    const svg = renderOgImageSvg({ title: "🚀 Ship fast with emojis 🎉", site: "acme.dev" });
    expect(/[\uD800-\uDFFF]/.test(svg.replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, ""))).toBe(false);

    const genDir = await makeTempDir("shipcard-gen-subpath-");
    await fs.mkdir(path.join(genDir, "public", "img"), { recursive: true });
    await fs.writeFile(path.join(genDir, "vite.config.ts"), "export default {};");
    await fs.mkdir(path.join(genDir, "dist"), { recursive: true });
    await fs.writeFile(
      path.join(genDir, "dist", "index.html"),
      '<!doctype html><html lang="en"><head><title>Subpath Site</title><meta name="description" content="Hosted under a subpath." /></head><body></body></html>',
    );
    const ogRes = await generateOgImage(genDir, {
      format: "svg",
      siteUrl: "https://user.github.io/repo",
      output: path.join(genDir, "public", "img", "card.svg"),
      dryRun: true,
    });
    expect(ogRes.snippet).toContain('content="https://user.github.io/repo/img/card.svg"');

    const llmsRes = await generateLlmsTxt(genDir, {
      siteUrl: "https://user.github.io/repo",
      title: "Line1\nLine2",
      dryRun: true,
    });
    expect(llmsRes.content).toContain("# Line1 Line2\n");
    expect(llmsRes.content).toContain("https://user.github.io/repo/");
  });
});

describe("hardening: CLI flags, init, MCP, and build plugins", () => {
  it("supports --no-offline, --no-config, auto-mkdir for --output/--preview, and omits npm ci for Hugo", async () => {
    const dir = await makeTempDir("shipcard-cli-hard-");
    await fs.writeFile(path.join(dir, "index.html"), "<html><head><title>Hi</title></head></html>");
    await fs.writeFile(
      path.join(dir, "shipcard.config.json"),
      JSON.stringify({ offline: true, failBelow: 99 }),
    );

    const { stdout: noOfflineOut } = await execFileAsync(
      process.execPath,
      [CLI_PATH, "--print-config", "--no-offline"],
      { cwd: dir },
    );
    expect(JSON.parse(noOfflineOut).offline).toBe(false);

    const { stdout: noConfigOut } = await execFileAsync(
      process.execPath,
      [CLI_PATH, "--print-config", "--no-config"],
      { cwd: dir },
    );
    expect(JSON.parse(noConfigOut).source).toBeNull();
    expect(JSON.parse(noConfigOut).failBelow).toBeNull();

    await execFileAsync(
      process.execPath,
      [
        CLI_PATH,
        dir,
        "--no-config",
        "--no-images",
        "--output",
        path.join(dir, "nested", "reports", "out.json"),
        "--preview",
        path.join(dir, "nested", "previews", "card.html"),
        "--json",
      ],
      { cwd: dir },
    );
    expect((await fs.stat(path.join(dir, "nested", "reports", "out.json"))).isFile()).toBe(true);
    expect((await fs.stat(path.join(dir, "nested", "previews", "card.html"))).isFile()).toBe(true);

    const hugoDir = await makeTempDir("shipcard-hugo-init-");
    await fs.writeFile(path.join(hugoDir, "hugo.toml"), 'baseURL = "https://hugo.example"\n');
    await initAgentSetup(hugoDir, { ci: true });
    const wf = await fs.readFile(path.join(hugoDir, ".github", "workflows", "shipcard.yml"), "utf8");
    expect(wf).toContain("run: hugo");
    expect(wf).not.toContain("npm ci");
  });

  it("supports MCP 2025-11-25 protocol and stays silent on notifications", async () => {
    const init = await handleMcpMessage({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2025-11-25" },
    });
    expect((init?.result as { protocolVersion: string }).protocolVersion).toBe("2025-11-25");

    const pingNotification = await handleMcpMessage({ jsonrpc: "2.0", method: "ping" });
    expect(pingNotification).toBeNull();
  });

  it("skips Vite library builds, failed closeBundle calls, and empty-HTML SSR builds", async () => {
    const dir = await makeTempDir("shipcard-plugins-hard-");
    await fs.mkdir(path.join(dir, "dist"), { recursive: true });

    let called = false;
    const viteLib = shipcardVite({ silent: true, onReport: () => { called = true; } });
    viteLib.configResolved({ root: dir, build: { outDir: "dist", lib: { entry: "src/index.ts" } } });
    await viteLib.closeBundle();
    expect(called).toBe(false);

    const viteErr = shipcardVite({ silent: true, onReport: () => { called = true; } });
    viteErr.configResolved({ root: dir, build: { outDir: "dist" } });
    await viteErr.closeBundle(new Error("Rollup build failed"));
    expect(called).toBe(false);

    // No HTML in dist -> skips cleanly without throwing NoHtmlFilesError
    await expect(viteErr.closeBundle()).resolves.toBeUndefined();

    const astro = shipcardAstro({ silent: true, onReport: () => { called = true; } });
    astro.hooks["astro:config:done"]({ config: { root: new URL(`file://${dir}/`) } });
    await expect(astro.hooks["astro:build:done"]({ dir: new URL(`file://${dir}/dist/`) })).resolves.toBeUndefined();
    expect(called).toBe(false);
  });
});
