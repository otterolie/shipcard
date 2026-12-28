import { issue, type WarningCode } from "../codes.js";
import type { AuditOptions, ImageAudit, PageReport, SocialMeta, Warning } from "../types.js";
import { extractMetaWithStats, type MetaExtraction } from "../meta/extract.js";
import { checkPageSignals, pageUrlPath } from "../discovery/index.js";
import { contentIssues } from "../meta/content.js";
import { isValidTwitterCard, normalizeTwitterCard } from "../meta/twitter-card.js";
import { findDuplicateCoreTags, pageStatus, scorePage } from "../scoring/score.js";
import { validateImage, type ImageProbeCache } from "../image/validate.js";
import { platformPreviews } from "../platforms/preview.js";
import { LATE_META_BYTES } from "../limits.js";
import { resolveUserAgent } from "../util/bots.js";
import { formatBytes } from "../util/text.js";
import { isLocalhostUrl, isPlaceholderUrl, isRelativeOrPathOnly } from "../util/url.js";
import { VERSION } from "../version.js";

export type AuditHtmlOptions = AuditOptions & {
  source: string;
  path: string;
  sourceFile?: string;
  sourceUrl?: string;
  searchRoot?: string;
  imageCache?: ImageProbeCache;
  /** The document already parsed by the caller, so it is not parsed twice. */
  extraction?: MetaExtraction;
  /** Warnings found while fetching the page. */
  extraWarnings?: Warning[];
  /** Robots directives parsed from an HTTP X-Robots-Tag response header. */
  responseRobots?: string[];
};

/** Audit a single HTML document and produce a scored PageReport. */
export async function auditHtml(html: string, options: AuditHtmlOptions): Promise<PageReport> {
  const { meta, signals, lastSocialTagByte, isSpaShell } = options.extraction ?? extractMetaWithStats(html);
  const responseRobots = options.responseRobots ?? [];
  // noindex pages (404s, thank-you pages) are not shared, so missing card tags
  // are not issues there. The meta-robots-noindex / x-robots-tag-noindex notice still catches a mistake.
  const noindex =
    signals.robots.includes("noindex") ||
    signals.robots.includes("none") ||
    responseRobots.includes("noindex") ||
    responseRobots.includes("none");
  const warnings = collectMetaWarnings(meta, { noindex }).filter(
    (w) => !(noindex && MISSING_TAG_CODES.has(w.code)),
  );
  const discovery = options.discovery === false ? null : checkPageSignals(signals, { responseRobots, home: pageUrlPath(options.path) === "/" });
  if (discovery) warnings.push(...discovery.warnings);

  if (options.extraWarnings) warnings.push(...options.extraWarnings);

  if (isSpaShell && !noindex) {
    warnings.push(
      issue(
        "spa-client-only-shell",
        "This HTML looks like an empty client-rendered SPA shell with no Open Graph tags. Social crawlers do not execute JavaScript, so client-side document.title or meta injection will not fix link previews.",
      ),
    );
  }

  if (lastSocialTagByte > LATE_META_BYTES) {
    warnings.push(issue("meta-too-late", `Social meta tags appear at ${formatBytes(lastSocialTagByte)} into the HTML. Crawlers like Slack, WhatsApp, and Discord may truncate responses past 50-256 KB; place social tags near the top of <head>.`));
  }

  const userAgent = options.as ? resolveUserAgent(options.as, options.version ?? VERSION).userAgent : undefined;
  const resolveOpts = {
    baseUrl: options.baseUrl,
    baseDir: options.baseDir,
    sourceUrl: options.sourceUrl,
    sourceFile: options.sourceFile,
    searchRoot: options.searchRoot,
    siteUrl: options.siteUrl,
    timeoutMs: options.timeoutMs,
    offline: options.offline,
    userAgent,
    cache: options.imageCache,
    fetchImpl: options.fetchImpl,
  };

  const imageSources = collectImageSources(meta);
  let images: ImageAudit[] = [];
  let image: ImageAudit | null = null;

  if (options.validateImages !== false) {
    const isSummaryTwitterCard = normalizeTwitterCard(meta.twitterCard) === "summary";
    images = await Promise.all(
      imageSources.map(({ url, label }) =>
        validateImage(url, {
          ...resolveOpts,
          label,
          allowSquare: label === "twitter:image" && isSummaryTwitterCard,
        }),
      ),
    );
    image = images[0] ?? null;
    for (const img of images) {
      warnings.push(...img.warnings);
    }

    if (image?.found && image.width && image.height) {
      const declaredW = parseInt(meta.raw.openGraph["image:width"]?.[0] ?? "", 10);
      const declaredH = parseInt(meta.raw.openGraph["image:height"]?.[0] ?? "", 10);
      if (
        Number.isFinite(declaredW) &&
        Number.isFinite(declaredH) &&
        (declaredW !== image.width || declaredH !== image.height)
      ) {
        const smaller = image.width < declaredW || image.height < declaredH;
        const hint = smaller
          ? " The file is smaller than declared (check your image pipeline's upscale settings)."
          : " Update og:image:width and og:image:height to match the actual file.";
        warnings.push(issue("og-image-dimensions-mismatch", `og:image:width/height is ${declaredW}x${declaredH} but the file is ${image.width}x${image.height}.${hint}`));
      }
    }
  }

  checkUrlWarning(meta.url, "og:url", "og-url", warnings);
  checkUrlWarning(meta.canonical, "canonical", "canonical", warnings);
  for (const { url, label } of imageSources) {
    if (isPlaceholderUrl(url)) {
      warnings.push(issue("placeholder-url", `${label} uses a placeholder URL ("${url}").`));
    }
  }

  const scored = scorePage(meta, image, {
    imagesSkipped: options.validateImages === false,
    noindex,
  });
  const { coverage, checks } = scored;
  // A noindex page with no card tags has nothing that applies; that is not a failure.
  const nothingApplies = noindex && coverage === 0;
  const score = nothingApplies ? 100 : scored.score;
  let platforms = platformPreviews(meta, image, options.validateImages === false ? undefined : images);
  if (noindex) {
    platforms = platforms.map((p) => ({
      ...p,
      warnings: p.warnings.filter((w) => !MISSING_TAG_CODES.has(w.code)),
    }));
  }

  return {
    path: options.path,
    source: options.source,
    score,
    coverage,
    status: pageStatus(score, warnings),
    meta,
    image,
    images,
    checks,
    warnings,
    platforms,
    ...(discovery ? { signals: discovery.summary } : {}),
    ...(noindex ? { notScored: "noindex" as const } : {}),
  };
}

/** Warnings that only say a card tag is missing; not issues on noindex pages. */
const MISSING_TAG_CODES = new Set<string>([
  "missing-og-title",
  "missing-og-description",
  "missing-og-image",
  "missing-twitter-card",
  "missing-canonical",
  "platform-missing-og-title",
  "platform-missing-og-description",
  "platform-missing-og-image",
  "linkedin-no-image",
  "pinterest-no-image",
  "x-missing-card",
] satisfies WarningCode[]);

function checkUrlWarning(
  value: string | null,
  label: string,
  codePrefix: "og-url" | "canonical",
  warnings: Warning[],
): void {
  if (isPlaceholderUrl(value)) {
    warnings.push(issue("placeholder-url", `${label} uses a placeholder URL ("${value}").`));
  } else if (isLocalhostUrl(value)) {
    warnings.push(issue(`${codePrefix}-localhost`, `${label} points to localhost ("${value}").`));
  } else if (isRelativeOrPathOnly(value)) {
    warnings.push(issue(`${codePrefix}-relative`, `${label} is not an absolute URL ("${value}"). Use an https:// URL.`));
  }
}

function collectImageSources(meta: SocialMeta): Array<{ url: string; label: string }> {
  const out: Array<{ url: string; label: string }> = [];
  const seen = new Set<string>();

  const push = (url: string | undefined, label: string) => {
    if (!url || seen.has(url)) return;
    seen.add(url);
    out.push({ url, label });
  };

  for (const url of meta.raw.openGraph["image"] ?? []) {
    push(url, "og:image");
  }
  if (out.length === 0) {
    for (const url of meta.raw.openGraph["image:url"] ?? []) {
      push(url, "og:image");
    }
  }
  if (out.length === 0) {
    for (const url of meta.raw.openGraph["image:secure_url"] ?? []) {
      push(url, "og:image");
    }
  }
  const twitterImages = meta.raw.twitter["image"]?.length
    ? meta.raw.twitter["image"]
    : (meta.raw.twitter["image:src"] ?? []);
  for (const url of twitterImages) {
    push(url, "twitter:image");
  }

  return out;
}

function collectMetaWarnings(meta: SocialMeta, opts: { noindex?: boolean } = {}): Warning[] {
  const w: Warning[] = [];
  const og = meta.raw.openGraph;
  const hasOgImage = !!(og["image"]?.[0] || og["image:url"]?.[0] || og["image:secure_url"]?.[0]);

  if (!og["title"]?.[0]) w.push(missing("missing-og-title", "og:title"));
  if (!og["description"]?.[0]) w.push(missing("missing-og-description", "og:description"));
  if (!hasOgImage) w.push(missing("missing-og-image", "og:image"));
  for (const c of contentIssues(meta, { ogOnly: opts.noindex })) w.push(issue(c.code, c.message));
  if (!meta.twitterCard) {
    w.push(missing("missing-twitter-card", "twitter:card"));
  } else if (!isValidTwitterCard(meta.twitterCard)) {
    w.push(issue("invalid-twitter-card", `twitter:card="${meta.twitterCard}" is not valid (use "summary_large_image", "summary", "app", or "player").`));
  }
  if (!meta.canonical) w.push(missing("missing-canonical", "canonical link"));

  if (hasOgImage && !og["image:alt"]?.[0]) {
    w.push(issue("og-image-alt-missing", "og:image:alt is missing."));
  }

  const dupes = findDuplicateCoreTags(meta);
  if (dupes.length > 0) {
    w.push(issue("duplicate-core-tags", `Duplicate core tags: ${dupes.join(", ")}.`));
  }
  return w;
}

function missing(code: WarningCode, name: string): Warning {
  return issue(code, `${name} is missing.`);
}
