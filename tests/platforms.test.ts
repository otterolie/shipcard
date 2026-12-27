import { describe, it, expect } from "vitest";
import { auditHtml, renderTerminal, toBriefReport } from "../src/index.js";
import { platformPreviews } from "../src/platforms/preview.js";
import { extractMeta } from "../src/meta/extract.js";
import type { ImageAudit, PlatformPreview, Platform } from "../src/types.js";
import { GOOD_PNG } from "./helpers.js";

function byPlatform(previews: PlatformPreview[], p: Platform): PlatformPreview {
  const found = previews.find((x) => x.platform === p);
  if (!found) throw new Error(`platform ${p} missing`);
  return found;
}

const longTitle = "T".repeat(120);
const longDesc = "D".repeat(300);

const richHtml = `
  <html><head>
    <title>Fallback Title</title>
    <meta name="description" content="Fallback description." />
    <meta property="og:title" content="${longTitle}" />
    <meta property="og:description" content="${longDesc}" />
    <meta property="og:image" content="https://example.com/og.png" />
    <meta property="og:url" content="https://example.com/" />
    <meta property="og:site_name" content="Example" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${longTitle}" />
    <meta name="twitter:description" content="${longDesc}" />
    <meta name="twitter:image" content="https://example.com/twitter.png" />
    <link rel="canonical" href="https://example.com/" />
  </head></html>
`;

function imageAudit(overrides: Partial<ImageAudit> = {}): ImageAudit {
  return {
    source: "https://example.com/og.png",
    resolvedSource: "https://example.com/og.png",
    found: true,
    external: true,
    contentType: "image/png",
    width: 1200,
    height: 630,
    sizeBytes: 50_000,
    format: "png",
    warnings: [],
    ...overrides,
  };
}

describe("platform previews: fallback chains", () => {
  it("X reads twitter:title first, falls back to og:title, then <title>", () => {
    const meta = extractMeta(richHtml);
    const x = byPlatform(platformPreviews(meta, imageAudit()), "x");
    expect(x.title.source).toBe("twitter:title");
    expect(x.title.value?.startsWith("T")).toBe(true);

    const noTwitter = extractMeta(`
      <html><head>
        <title>Fallback</title>
        <meta property="og:title" content="OG only" />
      </head></html>
    `);
    const x2 = byPlatform(platformPreviews(noTwitter, null), "x");
    expect(x2.title.source).toBe("og:title");
    expect(x2.title.value).toBe("OG only");
  });

  it("LinkedIn and Meta ignore twitter:* tags", () => {
    const meta = extractMeta(richHtml);
    const li = byPlatform(platformPreviews(meta, imageAudit()), "linkedin");
    expect(li.title.source).toBe("og:title");
    expect(li.description.source).toBe("og:description");
    expect(li.image.source).toBe("og:image");

    const fb = byPlatform(platformPreviews(meta, imageAudit()), "meta");
    expect(fb.title.source).toBe("og:title");
    expect(fb.image.source).toBe("og:image");
  });

  it("uses per-image probes when images array is passed", () => {
    const meta = extractMeta(richHtml);
    const ogProbe = imageAudit({ source: "https://example.com/og.png", width: 1200, height: 630 });
    const twProbe = imageAudit({
      source: "https://example.com/twitter.png",
      found: false,
      width: null,
      height: null,
    });
    const previews = platformPreviews(meta, ogProbe, [ogProbe, twProbe]);
    expect(byPlatform(previews, "meta").image.rendersAsLarge).toBe(true);
    expect(byPlatform(previews, "x").image.meetsMinimum).toBe(false);
    expect(byPlatform(previews, "x").cardLayout).toBe("summary");
  });

  it("marks failed/404 image probes as meetsMinimum = false", () => {
    const meta = extractMeta(richHtml);
    const missing = imageAudit({ found: false, width: null, height: null });
    const fb = byPlatform(platformPreviews(meta, missing), "meta");
    expect(fb.image.meetsMinimum).toBe(false);
    expect(fb.cardLayout).toBe("none");
  });
});

describe("platform previews: truncation", () => {
  it("X truncates titles to 70 chars", () => {
    const meta = extractMeta(richHtml);
    const x = byPlatform(platformPreviews(meta, imageAudit()), "x");
    expect(x.title.truncated).toBe(true);
    expect(x.title.value?.length).toBeLessThanOrEqual(70);
    expect(x.title.value?.endsWith("…")).toBe(true);
  });

  it("Discord allows titles up to 256 chars without truncating", () => {
    const meta = extractMeta(richHtml);
    const d = byPlatform(platformPreviews(meta, imageAudit()), "discord");
    expect(d.title.truncated).toBe(false);
  });

  it("iMessage truncates titles to 60 chars", () => {
    const meta = extractMeta(richHtml);
    const im = byPlatform(platformPreviews(meta, imageAudit()), "imessage");
    expect(im.title.truncated).toBe(true);
    expect(im.title.value?.length).toBeLessThanOrEqual(60);
  });
});

describe("platform previews: X card layout", () => {
  it("renders large card when twitter:card=summary_large_image and image is big enough", () => {
    const meta = extractMeta(richHtml);
    const x = byPlatform(platformPreviews(meta, imageAudit()), "x");
    expect(x.cardLayout).toBe("large");
    expect(x.warnings.find((w) => w.code === "x-missing-card")).toBeUndefined();
  });

  it("warns when twitter:card is missing", () => {
    const meta = extractMeta(`
      <html><head>
        <meta property="og:title" content="T" />
        <meta property="og:image" content="https://example.com/og.png" />
      </head></html>
    `);
    const x = byPlatform(platformPreviews(meta, imageAudit()), "x");
    expect(x.warnings.some((w) => w.code === "x-missing-card")).toBe(true);
  });

  it("falls back to summary card when image is too small for summary_large_image", () => {
    const meta = extractMeta(richHtml);
    const small = imageAudit({ width: 200, height: 100 });
    const x = byPlatform(platformPreviews(meta, small), "x");
    expect(x.cardLayout).toBe("summary");
    expect(x.warnings.some((w) => w.code === "x-image-too-small")).toBe(true);
  });
});

describe("platform previews: Meta card layout", () => {
  it("renders large card when image meets 600x315", () => {
    const meta = extractMeta(richHtml);
    const fb = byPlatform(platformPreviews(meta, imageAudit()), "meta");
    expect(fb.cardLayout).toBe("large");
  });

  it("falls back to small thumbnail card for smaller images", () => {
    const meta = extractMeta(richHtml);
    const fb = byPlatform(platformPreviews(meta, imageAudit({ width: 400, height: 200 })), "meta");
    expect(fb.cardLayout).toBe("summary");
    expect(fb.warnings.some((w) => w.code === "meta-image-small-card")).toBe(true);
  });

  it("renders no card at all when og:image is missing", () => {
    const meta = extractMeta(`<html><head><title>T</title></head></html>`);
    const fb = byPlatform(platformPreviews(meta, null), "meta");
    expect(fb.cardLayout).toBe("none");
  });
});

describe("platform previews: Discord card layout", () => {
  it("upgrades to large embed when twitter:card=summary_large_image", () => {
    const meta = extractMeta(richHtml);
    const d = byPlatform(platformPreviews(meta, imageAudit()), "discord");
    expect(d.cardLayout).toBe("large");
  });

  it("renders inline thumbnail without summary_large_image and warns about it", () => {
    const meta = extractMeta(`
      <html><head>
        <meta property="og:title" content="T" />
        <meta property="og:image" content="https://example.com/og.png" />
      </head></html>
    `);
    const d = byPlatform(platformPreviews(meta, imageAudit()), "discord");
    expect(d.cardLayout).toBe("inline");
    expect(d.warnings.some((w) => w.code === "discord-small-embed")).toBe(true);
  });
});

describe("platform previews: supported platforms", () => {
  it("returns all 11 supported platforms in order", () => {
    const meta = extractMeta(`<html><head></head></html>`);
    const previews = platformPreviews(meta, null);
    expect(previews.map((p) => p.platform)).toEqual([
      "meta",
      "linkedin",
      "x",
      "pinterest",
      "slack",
      "discord",
      "whatsapp",
      "telegram",
      "bluesky",
      "mastodon",
      "imessage",
    ]);
  });

  it("Pinterest reports non-tall images as info (not warning) while keeping the 2:3 note in terminal output", async () => {
    const meta = extractMeta(`<html><head><meta property="og:image" content="https://ex.com/og.png" /></head></html>`);
    const p = byPlatform(platformPreviews(meta, imageAudit({ width: 1200, height: 630 })), "pinterest");
    expect(p.image.source).toBe("og:image");
    const note = p.warnings.find((w) => w.code === "pinterest-image-not-vertical");
    expect(note?.severity).toBe("info");

    const cleanHtml = `<!doctype html><html lang="en"><head>
      <title>Acme: fast link previews for teams</title>
      <meta property="og:title" content="Acme: fast link previews for teams" />
      <meta property="og:description" content="Acme validates every Open Graph and X card before you ship to production." />
      <meta property="og:image" content="https://acme.example/og.png" />
      <meta property="og:image:alt" content="Acme social preview card" />
      <meta name="twitter:card" content="summary_large_image" />
      <link rel="canonical" href="https://acme.example/" />
      <script type="application/ld+json">{"@context":"https://schema.org","@type":"WebSite","name":"Acme","url":"https://acme.example/"}</script>
    </head></html>`;
    const mockFetch = async () =>
      new Response(GOOD_PNG, { status: 200, headers: { "content-type": "image/png" } });
    const page = await auditHtml(cleanHtml, {
      source: "https://acme.example/",
      path: "https://acme.example/",
      fetchImpl: mockFetch as typeof fetch,
    });
    const allWarnings = [...page.warnings, ...page.platforms.flatMap((pl) => pl.warnings)];
    expect(allWarnings.filter((w) => w.severity === "warning" || w.severity === "error")).toEqual([]);

    const report = {
      tool: "shipcard" as const,
      version: "0.6.2",
      createdAt: new Date().toISOString(),
      target: { type: "url" as const, input: "https://acme.example/" },
      summary: { score: page.score, minScore: page.score, coverage: page.coverage, pagesScanned: 1, passed: 1, warnings: 0, failed: 0 },
      pages: [page],
    };
    expect(toBriefReport(report).pages[0].issues).toEqual([]);
    const terminal = renderTerminal(report, { color: false });
    expect(terminal).toMatch(/✓ Pinterest.*2:3/);
  });

  it("WhatsApp warns when image exceeds 600 KB", () => {
    const meta = extractMeta(`<html><head><meta property="og:image" content="https://ex.com/big.jpg" /></head></html>`);
    const big = imageAudit({ sizeBytes: 800 * 1024, width: 1200, height: 630 });
    const wa = byPlatform(platformPreviews(meta, big), "whatsapp");
    expect(wa.warnings.some((w) => w.code === "whatsapp-image-too-large")).toBe(true);
  });

  it("LinkedIn requires at least 1200x627 (not 1200x300) for rendersAsLarge", () => {
    const meta = extractMeta(`<html><head><meta property="og:title" content="T"/><meta property="og:image" content="https://ex.com/og.png" /></head></html>`);
    const banner = imageAudit({ width: 1200, height: 300 });
    const li = byPlatform(platformPreviews(meta, banner), "linkedin");
    expect(li.image.rendersAsLarge).toBe(false);
    expect(li.warnings.some((w) => w.code === "linkedin-image-too-small")).toBe(true);
  });
});
