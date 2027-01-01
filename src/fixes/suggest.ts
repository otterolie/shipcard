import type { AuditReport, PageReport } from "../types.js";
import { ogImageHint } from "../frameworks/detect.js";
import {
  MIN_LARGE_IMAGE_HEIGHT,
  RECOMMENDED_IMAGE_HEIGHT,
  RECOMMENDED_IMAGE_WIDTH,
  WHATSAPP_MAX_IMAGE_BYTES,
} from "../limits.js";
import { escapeHtml } from "../util/text.js";
import { isHttpUrl, isLocalhostUrl, isPlaceholderUrl, normalizeSiteOrigin } from "../util/url.js";
import { cardText, contentIssues, isPlaceholderText, isPlaceholderTitle } from "../meta/content.js";
import { isValidTwitterCard } from "../meta/twitter-card.js";
import { isOversizedImage, isTooLargeForWhatsApp } from "../scoring/checks.js";
import type { Fix, FixCategory } from "./types.js";

const IMAGE_FIX_IDS = new Set([
  "fix-og-image",
  "fix-image-readable",
  "fix-og-image-too-large",
  "fix-og-image-whatsapp-size",
  "fix-image-dimensions",
  "fix-og-image-aspect-ratio",
]);

const FIX_BUNDLE_ORDER = [
  "fix-og-title",
  "fix-og-description",
  "fix-og-image-combined",
  "fix-og-image",
  "fix-og-image-absolute",
  "fix-og-image-localhost",
  "fix-og-image-https",
  "fix-og-image-alt",
  "fix-og-url-localhost",
  "fix-twitter-card",
  "fix-canonical",
  "fix-canonical-localhost",
];

const CATEGORY_ORDER: readonly FixCategory[] = ["tag", "image", "url", "duplicate"];

function aspectRatioFix(weight: number): Fix {
  return {
    id: "fix-og-image-aspect-ratio",
    label: `Crop og:image closer to 1.91:1 (${RECOMMENDED_IMAGE_WIDTH}x${RECOMMENDED_IMAGE_HEIGHT})`,
    weight,
    explain: "Square, portrait, or ultra-wide images get cropped on X, Meta and LinkedIn cards.",
    category: "image",
  };
}

function duplicateTagsFix(weight: number): Fix {
  return {
    id: "fix-duplicate-tags",
    label: "Remove duplicate core tags",
    weight,
    explain: "Keep at most one copy of og:title, og:description, og:image, twitter:card, and canonical.",
    category: "duplicate",
  };
}

/** Generate prioritized fixes for a page. Pass the full report to inherit host and working images from sibling pages. */
export function fixesForPage(
  page: PageReport,
  report?: AuditReport,
  options?: { siteUrl?: string },
): Fix[] {
  const host = inferHost(page, report, options?.siteUrl);
  const pageUrl = inferPageUrl(page, host);
  const suggestedImage = suggestImage(page, report, host);
  // Bracketed placeholders are flagged by the content-quality check, so they can't ship by accident.
  const { title: cardTitle, description: cardDescription } = cardText(page.meta);
  const suggestedTitle =
    cardTitle && !isPlaceholderTitle(cardTitle, page.meta) ? cardTitle : "[Page title, 10-70 characters]";
  const suggestedDescription =
    cardDescription && !isPlaceholderText(cardDescription)
      ? cardDescription
      : "[What this page offers, 50-200 characters]";

  const scoreScale = page.coverage > 0 ? 100 / page.coverage : 1;
  const ogImageHow = report?.framework ? ogImageHint(report.framework) : undefined;
  const fixes: Fix[] = [];
  const checkIds = new Set<string>();
  let productionUrlsWeight = 0;

  for (const check of page.checks) {
    if (check.passed || check.status === "skipped") continue;
    checkIds.add(check.id);
    // Weights are raw check points; scale them to score points when some checks were skipped.
    const missingPoints = Math.round(Math.max(0, check.weight - check.earned) * scoreScale);
    if (check.id === "production-urls") {
      productionUrlsWeight = missingPoints;
      continue;
    }
    const fix = checkToFix(check.id, missingPoints, {
      host,
      pageUrl,
      suggestedImage,
      suggestedTitle,
      suggestedDescription,
      page,
      ogImageHow,
    });
    if (fix) fixes.push(fix);
  }

  const hasWarning = (...codes: string[]) => page.warnings.some((w) => codes.includes(w.code));

  const urlFixes: Fix[] = [];

  if (hasWarning("og-url-localhost", "og-url-relative")) {
    urlFixes.push({
      id: "fix-og-url-localhost",
      label: "Point og:url at production",
      weight: 0,
      explain: "og:url must be an absolute https:// URL. Crawlers cannot use localhost or relative addresses.",
      snippet: `<meta property="og:url" content="${escapeHtml(pageUrl)}">`,
      category: "url",
    });
  }

  if (hasWarning("canonical-localhost", "canonical-relative")) {
    urlFixes.push({
      id: "fix-canonical-localhost",
      label: "Point canonical at production",
      weight: 0,
      explain: "canonical must be an absolute https:// URL. Crawlers cannot use localhost or relative addresses.",
      snippet: `<link rel="canonical" href="${escapeHtml(pageUrl)}">`,
      category: "url",
    });
  }

  if (hasWarning("og-image-alt-missing")) {
    fixes.push({
      id: "fix-og-image-alt",
      label: "Add og:image:alt",
      weight: 0,
      explain: "Screen readers read og:image:alt aloud on platforms that support it.",
      snippet: `<meta property="og:image:alt" content="${escapeHtml(suggestedTitle.startsWith("[") ? "[What the image shows]" : suggestedTitle)}">`,
      category: "image",
    });
  }

  if (hasWarning("duplicate-core-tags") && !checkIds.has("no-duplicate-core-tags")) {
    fixes.push(duplicateTagsFix(0));
  }

  if (hasWarning("og-image-relative")) {
    const absImage = resolveRelativeToUrl(page.meta.image, pageUrl) ?? suggestedImage.url;
    urlFixes.push({
      id: "fix-og-image-absolute",
      label: "Use an absolute URL for og:image",
      weight: 0,
      explain: "Most social crawlers require an absolute https:// URL for og:image.",
      snippet: `<meta property="og:image" content="${escapeHtml(absImage)}">`,
      category: "image",
    });
  }

  if (hasWarning("og-image-localhost")) {
    const prodImage = swapLocalhostOrigin(page.meta.image, host) ?? suggestedImage.url;
    urlFixes.push({
      id: "fix-og-image-localhost",
      label: "Point og:image at production",
      weight: 0,
      explain: "og:image points to localhost, which external social crawlers cannot reach.",
      snippet: `<meta property="og:image" content="${escapeHtml(prodImage)}">`,
      category: "image",
    });
  }

  if (hasWarning("og-image-insecure")) {
    const httpsImage =
      page.meta.image && /^http:\/\//i.test(page.meta.image)
        ? page.meta.image.replace(/^http:\/\//i, "https://")
        : suggestedImage.url.replace(/^http:\/\//i, "https://");
    urlFixes.push({
      id: "fix-og-image-https",
      label: "Serve og:image over https",
      weight: 0,
      explain: "Some platforms block plain http:// preview images on secure pages.",
      snippet: `<meta property="og:image" content="${escapeHtml(httpsImage)}">`,
      category: "image",
    });
  }

  if (hasWarning("placeholder-url")) {
    urlFixes.push({
      id: "fix-placeholder-url",
      label: "Replace placeholder URL with your real domain",
      weight: 0,
      explain:
        "Social and canonical URLs must use your real public https:// domain, not a placeholder domain or bracketed template.",
      category: "url",
    });
  }

  if (productionUrlsWeight > 0) {
    if (urlFixes.length > 0) {
      urlFixes[0].weight = productionUrlsWeight;
    } else {
      urlFixes.push({
        id: "fix-production-urls",
        label: "Use absolute https:// URLs",
        weight: productionUrlsWeight,
        explain: "og:url, canonical and image tags need absolute https:// URLs (not localhost, relative paths, or data URIs).",
        category: "url",
      });
    }
  }
  fixes.push(...urlFixes);

  if (hasWarning("spa-client-only-shell")) {
    fixes.push({
      id: "fix-spa-shell",
      label: "Render social meta tags in static HTML or SSR",
      weight: 0,
      explain:
        "Social crawlers do not execute JavaScript. Put og:* and twitter:* tags in your HTML template, SSR metadata, or prerendered output rather than client-side document.title/useEffect.",
      category: "tag",
    });
  }

  if (hasWarning("og-image-svg")) {
    fixes.push({
      id: "fix-og-image-svg",
      label: "Export og:image as PNG, JPEG, or WebP",
      weight: 0,
      explain: "Social platforms do not render SVG link previews. Export a 1200x630 PNG, JPEG, or WebP.",
      category: "image",
    });
  }

  if (hasWarning("og-image-avif") && !checkIds.has("image-readable")) {
    fixes.push({
      id: "fix-og-image-avif",
      label: "Use PNG, JPEG, or WebP instead of AVIF",
      weight: 0,
      explain: "Several social platforms (including X and LinkedIn) do not reliably display AVIF link previews.",
      category: "image",
    });
  }

  if (hasWarning("og-image-aspect-ratio") && !checkIds.has("image-aspect-ratio")) {
    fixes.push(aspectRatioFix(0));
  }

  if (hasWarning("meta-too-late")) {
    fixes.push({
      id: "fix-meta-too-late",
      label: "Move social meta tags near the top of <head>",
      weight: 0,
      explain: "Crawlers like Slack, WhatsApp, and Discord truncate large HTML responses; place og:* and twitter:* tags before inline styles or scripts.",
      category: "tag",
    });
  }

  if (hasWarning("og-image-too-large") && !checkIds.has("image-readable")) {
    fixes.push(tooLargeFix(0));
  }

  return mergeImageFixes(fixes, suggestedImage.fromSibling, page, ogImageHow).sort(byImpactDesc);
}

/**
 * Fold the image checks into one fix. There are three different jobs, each with
 * its own id so grouped actions never mix them: add a missing tag, make an
 * existing URL load, or replace an image that loads but is the wrong size/shape.
 */
function mergeImageFixes(
  fixes: Fix[],
  fromSibling: boolean,
  page: PageReport,
  ogImageHow?: string,
): Fix[] {
  const imageFixes = fixes.filter((f) => IMAGE_FIX_IDS.has(f.id));
  if (imageFixes.length <= 1) return fixes;

  const totalWeight = imageFixes.reduce((sum, f) => sum + f.weight, 0);
  const missingTag = imageFixes.find((f) => f.id === "fix-og-image");
  const siblingNote = fromSibling
    ? " The snippet reuses a working image from another page on this site."
    : "";
  const rest = fixes.filter((f) => !IMAGE_FIX_IDS.has(f.id));

  if (missingTag) {
    const howNote = ogImageHow ? ` ${ogImageHow}` : "";
    return [
      ...rest,
      {
        id: "fix-og-image-combined",
        label: "Add a 1200x630 og:image",
        weight: totalWeight,
        explain: `Without og:image, social cards render without an image or not at all. Use a PNG, JPEG, or WebP at least 1200x630 (1.91:1) at an absolute https:// URL.${siblingNote}${howNote}`,
        ...(ogImageHow ? { how: ogImageHow } : {}),
        snippet: missingTag.snippet,
        category: "tag",
      },
    ];
  }

  const unreachable = page.image && !page.image.found
    ? page.image.warnings.find((w) => w.code === "og-image-not-found")
    : undefined;
  if (unreachable) {
    return [
      ...rest,
      {
        id: "fix-og-image-unreachable",
        label: "Make the og:image URL return the image",
        weight: totalWeight,
        explain: `${unreachable.message} The URL has to return the image with HTTP 200 to social crawlers.`,
        category: "image",
      },
    ];
  }

  return [
    ...rest,
    {
      id: "fix-og-image-replace",
      label: "Replace og:image with a valid 1200x630 image",
      weight: totalWeight,
      explain:
        "The current og:image could not be decoded as a PNG/JPEG/WebP, is over 5 MB (600 KB for WhatsApp), is smaller than 1200x630, or has an off aspect ratio.",
      category: "image",
    },
  ];
}

function tooLargeFix(weight: number): Fix {
  return {
    id: "fix-og-image-too-large",
    label: "Compress og:image below 5 MB",
    weight,
    explain: "Images over 5 MB are rejected by several platforms. Re-export as a compressed JPEG or PNG (under 600 KB for WhatsApp).",
    category: "image",
  };
}

/** Combine all snippet-bearing fixes in natural <head> order. */
export function fixBundle(fixes: Fix[]): string {
  const indexOf = (id: string) => {
    const i = FIX_BUNDLE_ORDER.indexOf(id);
    return i === -1 ? FIX_BUNDLE_ORDER.length : i;
  };
  const snippeted = fixes.filter((f) => f.snippet).sort((a, b) => indexOf(a.id) - indexOf(b.id));
  if (snippeted.length === 0) return "";
  return snippeted.map((f) => f.snippet).join("\n");
}

type FixContext = {
  host: string;
  pageUrl: string;
  suggestedImage: { url: string; fromSibling: boolean };
  suggestedTitle: string;
  suggestedDescription: string;
  page: PageReport;
  ogImageHow?: string;
};

function checkToFix(checkId: string, weight: number, ctx: FixContext): Fix | null {
  const t = escapeHtml(ctx.suggestedTitle);
  const d = escapeHtml(ctx.suggestedDescription);
  const i = escapeHtml(ctx.suggestedImage.url);
  const u = escapeHtml(ctx.pageUrl);

  switch (checkId) {
    case "og-title":
      return {
        id: "fix-og-title",
        label: "Add og:title",
        weight,
        explain: "The title most platforms show on the card.",
        snippet: `<meta property="og:title" content="${t}">`,
        category: "tag",
      };
    case "og-description":
      return {
        id: "fix-og-description",
        label: "Add og:description",
        weight,
        explain: "Most platforms show it under the title.",
        snippet: `<meta property="og:description" content="${d}">`,
        category: "tag",
      };
    case "og-image": {
      const base = ctx.suggestedImage.fromSibling
        ? "Primary preview image for social cards. The snippet reuses a working image from another page on this site."
        : "Primary preview image for social cards. Use a 1200x630 PNG, JPEG, or WebP.";
      return {
        id: "fix-og-image",
        label: "Add og:image",
        weight,
        explain: ctx.ogImageHow ? `${base} ${ctx.ogImageHow}` : base,
        ...(ctx.ogImageHow ? { how: ctx.ogImageHow } : {}),
        snippet: `<meta property="og:image" content="${i}">`,
        category: "tag",
      };
    }
    case "image-readable":
      if (isOversizedImage(ctx.page.image)) return tooLargeFix(weight);
      if (isTooLargeForWhatsApp(ctx.page.image) && ctx.page.checks.some((c) => c.id === "image-readable" && c.status === "partial")) {
        const kb = Math.round(WHATSAPP_MAX_IMAGE_BYTES / 1024);
        return {
          id: "fix-og-image-whatsapp-size",
          label: `Compress og:image below ${kb} KB`,
          weight,
          explain: `WhatsApp often shows the card without an image above ${kb} KB. Re-export it as a compressed JPEG, PNG or WebP.`,
          category: "image",
        };
      }
      return {
        id: "fix-image-readable",
        label: "Make og:image loadable",
        weight,
        explain: `Make sure ${
          ctx.page.meta.image ? `"${ctx.page.meta.image}"` : "the image URL"
        } returns a valid PNG, JPEG, or WebP with HTTP 200.`,
        category: "image",
      };
    case "image-dimensions":
      return {
        id: "fix-image-dimensions",
        label: `Resize og:image to at least ${RECOMMENDED_IMAGE_WIDTH}x${RECOMMENDED_IMAGE_HEIGHT}`,
        weight,
        explain: `Meta, LinkedIn, and X expect at least ${RECOMMENDED_IMAGE_WIDTH}x${RECOMMENDED_IMAGE_HEIGHT} (1.91:1) for large card layouts.`,
        category: "image",
      };
    case "image-aspect-ratio":
      return aspectRatioFix(weight);
    case "twitter-card":
      return {
        id: "fix-twitter-card",
        label: !ctx.page.meta.twitterCard
          ? "Add twitter:card"
          : isValidTwitterCard(ctx.page.meta.twitterCard)
            ? "Switch twitter:card to summary_large_image"
            : "Fix invalid twitter:card",
        weight,
        explain: 'Controls card layout on X and Discord. Use "summary_large_image" for a full-width image card.',
        snippet: `<meta name="twitter:card" content="summary_large_image">`,
        category: "tag",
      };
    case "canonical":
      return {
        id: "fix-canonical",
        label: "Add a canonical link",
        weight,
        explain: "Tells crawlers the canonical URL for this page.",
        snippet: `<link rel="canonical" href="${u}">`,
        category: "tag",
      };
    case "content-quality":
      return {
        id: "fix-content-quality",
        label: "Rewrite the card title and description",
        weight,
        explain: contentIssues(ctx.page.meta)
          .map((i) => i.message)
          .join(" "),
        category: "tag",
      };
    case "no-duplicate-core-tags":
      return duplicateTagsFix(weight);
    default:
      return null;
  }
}

function inferHost(page: PageReport, report?: AuditReport, siteUrl?: string): string {
  const fromOpt = hostFromUrl(normalizeSiteOrigin(siteUrl) ?? undefined);
  if (fromOpt) return fromOpt;

  const fromPage = extractHost(page);
  if (fromPage) return fromPage;

  if (report) {
    for (const other of report.pages) {
      if (other.path === page.path) continue;
      const fromOther = extractHost(other);
      if (fromOther) return fromOther;
    }
    const discoveryUrls = [
      ...(report.discoverability?.robotsTxt.sitemaps ?? []),
      report.discoverability?.sitemap.location ?? undefined,
      report.target.input,
    ];
    for (const candidate of discoveryUrls) {
      const fromDiscovery = hostFromUrl(candidate);
      if (fromDiscovery) return fromDiscovery;
    }
  }

  return "[your-domain.com]";
}

function hostFromUrl(candidate: string | null | undefined): string | null {
  if (!candidate || !isHttpUrl(candidate) || isLocalhostUrl(candidate) || isPlaceholderUrl(candidate)) {
    return null;
  }
  try {
    return new URL(candidate).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

function extractHost(page: PageReport): string | null {
  for (const candidate of [page.meta.canonical, page.meta.url, page.source]) {
    const host = hostFromUrl(candidate);
    if (host) return host;
  }
  return null;
}

function inferPageUrl(page: PageReport, host: string): string {
  for (const candidate of [page.meta.canonical, page.meta.url]) {
    if (!candidate || !isHttpUrl(candidate) || isLocalhostUrl(candidate) || isPlaceholderUrl(candidate)) {
      continue;
    }
    return candidate;
  }

  if (isHttpUrl(page.path)) {
    if (!isLocalhostUrl(page.path) && !isPlaceholderUrl(page.path)) return page.path;
    const swapped = swapLocalhostOrigin(page.path, host);
    if (swapped) return swapped;
  }

  const p = page.path === "/index.html" || page.path === "/stdin.html" ? "/" : page.path;
  const cleanPath = p.endsWith("/index.html") ? p.slice(0, -10) : p;
  return `https://${host}${cleanPath.startsWith("/") ? cleanPath : "/" + cleanPath}`;
}

function suggestImage(
  page: PageReport,
  report: AuditReport | undefined,
  host: string,
): { url: string; fromSibling: boolean } {
  if (report) {
    for (const other of report.pages) {
      if (other.path === page.path) continue;
      const img = other.image;
      if (
        img &&
        img.found &&
        img.width &&
        img.height &&
        img.width >= RECOMMENDED_IMAGE_WIDTH &&
        img.height >= MIN_LARGE_IMAGE_HEIGHT
      ) {
        const candidate = other.meta.image ?? img.resolvedSource;
        if (!isPlaceholderUrl(candidate)) return { url: candidate, fromSibling: true };
      }
    }
  }
  return { url: `https://${host}/og.png`, fromSibling: false };
}

function resolveRelativeToUrl(ref: string | null, pageUrl: string): string | null {
  if (!ref) return null;
  try {
    return new URL(ref, pageUrl).toString();
  } catch {
    // Handle bracketed placeholder host like https://[your-domain.com]/...
    const originMatch = pageUrl.match(/^(https?:\/\/[^/]+)/i);
    if (!originMatch) return null;
    const clean = ref.replace(/^\.\//, "");
    const pathPart = clean.startsWith("/") ? clean : `/${clean}`;
    return `${originMatch[1]}${pathPart}`;
  }
}

function swapLocalhostOrigin(ref: string | null, host: string): string | null {
  if (!ref || !isHttpUrl(ref)) return null;
  try {
    const u = new URL(ref);
    return `https://${host}${u.pathname}${u.search}`;
  } catch {
    return null;
  }
}

function byImpactDesc(a: Fix, b: Fix): number {
  if (b.weight !== a.weight) return b.weight - a.weight;
  return CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category);
}

