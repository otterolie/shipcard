import { describe, it, expect } from "vitest";
import {
  scorePage,
  statusFromScore,
  pageStatus,
  hasDuplicateCoreTags,
} from "../src/scoring/score.js";
import { isValidTwitterCard } from "../src/meta/twitter-card.js";
import { CHECKS } from "../src/scoring/checks.js";
import { extractMeta } from "../src/meta/extract.js";
import type { ImageAudit, SocialMeta } from "../src/types.js";

function emptyMeta(): SocialMeta {
  return extractMeta("<html><head></head></html>");
}

function fullMeta(): SocialMeta {
  return extractMeta(`
    <html><head>
      <title>Pricing | Example</title>
      <meta name="description" content="Plans and prices for Example, with a free tier for small teams." />
      <meta property="og:title" content="Pricing | Example" />
      <meta property="og:description" content="Plans and prices for Example, with a free tier for small teams." />
      <meta property="og:image" content="https://example.com/og.png" />
      <meta name="twitter:card" content="summary_large_image" />
      <link rel="canonical" href="https://example.com/" />
    </head></html>
  `);
}

function goodImage(): ImageAudit {
  return {
    source: "https://example.com/og.png",
    resolvedSource: "https://example.com/og.png",
    found: true,
    external: true,
    contentType: "image/png",
    width: 1200,
    height: 630,
    sizeBytes: 80_000,
    format: "png",
    warnings: [],
  };
}

describe("scorePage", () => {
  it("gives a perfect 100 with full metadata and a good 1200x630 image", () => {
    const { score, checks } = scorePage(fullMeta(), goodImage());
    expect(score).toBe(100);
    expect(checks.every((c) => c.passed && c.status === "pass")).toBe(true);
  });

  it("only credits no-duplicate-core-tags for empty metadata", () => {
    // production-urls and content-quality have nothing to check, so 5 of 85 points.
    const { score, checks } = scorePage(emptyMeta(), null);
    expect(score).toBe(6);
    const passed = checks.filter((c) => c.passed).map((c) => c.id);
    expect(passed).toEqual(["no-duplicate-core-tags"]);
  });

  it("excludes skipped image checks from the denominator when imagesSkipped is true", () => {
    const { score, checks } = scorePage(fullMeta(), null, { imagesSkipped: true });
    expect(score).toBe(100);
    const skipped = checks.filter((c) => c.status === "skipped").map((c) => c.id);
    expect(skipped).toEqual(["image-readable", "image-dimensions", "image-aspect-ratio"]);
  });

  it("excludes skipped image checks when image was skipped due to --offline", () => {
    const offlineImage: ImageAudit = {
      ...goodImage(),
      found: false,
      width: null,
      height: null,
      warnings: [{ severity: "warning", code: "og-image-offline", message: "Skipped (--offline)." }],
    };
    const { score, checks } = scorePage(fullMeta(), offlineImage);
    expect(score).toBe(100);
    expect(checks.find((c) => c.id === "image-readable")?.status).toBe("skipped");
  });

  it("gives partial credit for <title> and meta description fallbacks", () => {
    const meta = extractMeta(`
      <html><head>
        <title>Plain Title</title>
        <meta name="description" content="Plain desc" />
      </head></html>
    `);
    const { checks } = scorePage(meta, null);
    const titleCheck = checks.find((c) => c.id === "og-title");
    const descCheck = checks.find((c) => c.id === "og-description");
    expect(titleCheck?.status).toBe("partial");
    expect(titleCheck?.earned).toBe(8);
    expect(descCheck?.status).toBe("partial");
    expect(descCheck?.earned).toBe(5);
  });

  it("deducts 10 for an undersized image with valid aspect ratio", () => {
    const img: ImageAudit = { ...goodImage(), width: 800, height: 420 };
    const { score } = scorePage(fullMeta(), img);
    expect(score).toBe(90);
  });

  it("deducts 5 for an off-aspect-ratio image (e.g. 1200x1200 square)", () => {
    const img: ImageAudit = { ...goodImage(), width: 1200, height: 1200 };
    const { score, checks } = scorePage(fullMeta(), img);
    expect(score).toBe(95);
    expect(checks.find((c) => c.id === "image-aspect-ratio")?.passed).toBe(false);
  });

  it("gives partial credit for AVIF images", () => {
    const img: ImageAudit = { ...goodImage(), format: "avif", contentType: "image/avif" };
    const { score, checks } = scorePage(fullMeta(), img);
    expect(score).toBe(93);
    expect(checks.find((c) => c.id === "image-readable")?.status).toBe("partial");
  });

  it("deducts 30 when image is unreadable or SVG", () => {
    const unreadable: ImageAudit = { ...goodImage(), found: false, width: null, height: null };
    expect(scorePage(fullMeta(), unreadable).score).toBe(70);

    const svg: ImageAudit = { ...goodImage(), contentType: "image/svg+xml", format: "svg" };
    expect(scorePage(fullMeta(), svg).score).toBe(70);
  });

  it("fails production-urls (-10) on localhost canonical or relative og:image", () => {
    const localhostMeta = extractMeta(`
      <html><head>
        <title>Pricing | Example</title>
        <meta name="description" content="Plans and prices for Example, with a free tier for small teams." />
        <meta property="og:title" content="Pricing | Example" />
        <meta property="og:description" content="Plans and prices for Example, with a free tier for small teams." />
        <meta property="og:image" content="https://example.com/og.png" />
        <meta name="twitter:card" content="summary_large_image" />
        <link rel="canonical" href="http://localhost:3000/" />
      </head></html>
    `);
    const { score, checks } = scorePage(localhostMeta, goodImage());
    expect(score).toBe(90);
    expect(checks.find((c) => c.id === "production-urls")?.passed).toBe(false);
  });

  it("fails twitter-card check when twitter:card has an invalid value", () => {
    const badCardMeta = extractMeta(`
      <html><head>
        <title>Pricing | Example</title>
        <meta name="description" content="Plans and prices for Example, with a free tier for small teams." />
        <meta property="og:title" content="Pricing | Example" />
        <meta property="og:description" content="Plans and prices for Example, with a free tier for small teams." />
        <meta property="og:image" content="https://example.com/og.png" />
        <meta name="twitter:card" content="large" />
        <link rel="canonical" href="https://example.com/" />
      </head></html>
    `);
    const { score, checks } = scorePage(badCardMeta, goodImage());
    expect(score).toBe(95);
    expect(checks.find((c) => c.id === "twitter-card")?.passed).toBe(false);
    expect(isValidTwitterCard("large")).toBe(false);
    expect(isValidTwitterCard("summary_large_image")).toBe(true);
  });

  it("deducts 5 when duplicate core tags exist", () => {
    const meta = extractMeta(`
      <html><head>
        <title>Pricing | Example</title>
        <meta name="description" content="Plans and prices for Example, with a free tier for small teams." />
        <meta property="og:title" content="Pricing | Example" />
        <meta property="og:title" content="Plans | Example" />
        <meta property="og:description" content="Plans and prices for Example, with a free tier for small teams." />
        <meta property="og:image" content="https://example.com/og.png" />
        <meta name="twitter:card" content="summary_large_image" />
        <link rel="canonical" href="https://example.com/" />
      </head></html>
    `);
    expect(scorePage(meta, goodImage()).score).toBe(95);
  });
});

describe("statusFromScore and pageStatus", () => {
  it("classifies 90+ as pass, 70-89 as warn, below 70 as fail", () => {
    expect(statusFromScore(100)).toBe("pass");
    expect(statusFromScore(90)).toBe("pass");
    expect(statusFromScore(89)).toBe("warn");
    expect(statusFromScore(70)).toBe("warn");
    expect(statusFromScore(69)).toBe("fail");
    expect(statusFromScore(0)).toBe("fail");
  });

  it("caps status at warn when any error-level warning is present", () => {
    expect(pageStatus(100, [])).toBe("pass");
    expect(
      pageStatus(100, [{ severity: "warning", code: "og-image-too-large", message: "big" }]),
    ).toBe("pass");
    expect(
      pageStatus(100, [{ severity: "error", code: "og-image-not-found", message: "404 twitter" }]),
    ).toBe("warn");
    expect(
      pageStatus(50, [{ severity: "error", code: "og-image-not-found", message: "404" }]),
    ).toBe("fail");
  });
});

describe("hasDuplicateCoreTags", () => {
  it("returns false when each core tag appears at most once", () => {
    expect(hasDuplicateCoreTags(fullMeta())).toBe(false);
  });

  it("returns true when og:image is duplicated", () => {
    const meta = extractMeta(`
      <html><head>
        <meta property="og:image" content="a.png" />
        <meta property="og:image" content="b.png" />
      </head></html>
    `);
    expect(hasDuplicateCoreTags(meta)).toBe(true);
  });
});

describe("check registry", () => {
  it("weights add up to 100", () => {
    expect(CHECKS.reduce((sum, c) => sum + c.weight, 0)).toBe(100);
  });

  it("uses unique check ids", () => {
    const ids = CHECKS.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("content quality", () => {
  const page = (title: string, description: string) =>
    extractMeta(`
      <html><head>
        <title>${title}</title>
        <meta property="og:title" content="${title}" />
        <meta property="og:description" content="${description}" />
        <meta property="og:image" content="https://example.com/og.png" />
        <meta name="twitter:card" content="summary_large_image" />
        <link rel="canonical" href="https://example.com/" />
      </head></html>
    `);
  const DESC = "Plans and prices for Example, with a free tier for small teams.";
  const check = (meta: SocialMeta) =>
    scorePage(meta, goodImage()).checks.find((c) => c.id === "content-quality")!;

  it("fails template titles like Vite App", () => {
    expect(check(page("Vite App", DESC)).status).toBe("fail");
    expect(check(page("[Page title, 10-70 characters]", DESC)).status).toBe("fail");
  });

  it("gives partial credit for a description that is too short", () => {
    const result = check(page("Pricing | Example", "Cheap plans."));
    expect(result.status).toBe("partial");
    expect(result.earned).toBe(3);
  });

  it("gives partial credit when the description repeats the title", () => {
    const text = "Plans and prices for Example, with a free tier for small teams";
    expect(check(page(text, text)).status).toBe("partial");
  });

  it("passes real copy", () => {
    expect(check(page("Pricing | Example", DESC)).status).toBe("pass");
  });

  it("allows bare framework names when og:title is set, but flags them as template text without og:title", () => {
    for (const name of ["Astro", "Next.js", "Nuxt", "Remix", "SvelteKit", "Gatsby"]) {
      const withOg = page(name, DESC);
      expect(check(withOg).status).toBe("pass");
      expect(scorePage(withOg, goodImage()).score).toBe(100);

      const starter = extractMeta(`<html><head><title>${name}</title></head></html>`);
      expect(check(starter).status).toBe("fail");
    }

    // Multi-word starter titles still fail even when copied into og:title.
    for (const starterTitle of ["Welcome to Astro", "Create Next App", "Vite + React"]) {
      expect(check(page(starterTitle, DESC)).status).toBe("fail");
    }
  });
});

describe("production URLs and coverage", () => {
  it("skips production-urls on a page with no URLs at all", () => {
    const { checks } = scorePage(extractMeta("<html><head><title>Pricing | Example</title></head></html>"), null);
    expect(checks.find((c) => c.id === "production-urls")?.status).toBe("skipped");
  });

  it("reports the share of points that were checked", () => {
    expect(scorePage(fullMeta(), goodImage()).coverage).toBe(100);
    expect(scorePage(fullMeta(), null, { imagesSkipped: true }).coverage).toBe(70);
  });

  it("gives partial credit for a summary card when the image suits the large card", () => {
    const meta = extractMeta(`
      <html><head>
        <title>Pricing | Example</title>
        <meta property="og:title" content="Pricing | Example" />
        <meta property="og:description" content="Plans and prices for Example, with a free tier for small teams." />
        <meta property="og:image" content="https://example.com/og.png" />
        <meta name="twitter:card" content="summary" />
        <link rel="canonical" href="https://example.com/" />
      </head></html>
    `);
    const card = scorePage(meta, goodImage()).checks.find((c) => c.id === "twitter-card")!;
    expect(card.status).toBe("partial");
    expect(card.earned).toBe(3);
  });
});
