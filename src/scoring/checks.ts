import { cardText, contentIssues } from "../meta/content.js";
import { isValidTwitterCard } from "../meta/twitter-card.js";
import {
  MAX_IMAGE_ASPECT,
  MAX_IMAGE_BYTES,
  MIN_IMAGE_ASPECT,
  MIN_LARGE_IMAGE_HEIGHT,
  RECOMMENDED_IMAGE_HEIGHT,
  RECOMMENDED_IMAGE_WIDTH,
  WHATSAPP_MAX_IMAGE_BYTES,
} from "../limits.js";
import type { CheckStatus, ImageAudit, SocialMeta } from "../types.js";
import {
  isDataUrl,
  isHttpUrl,
  isLocalhostUrl,
  isPlaceholderUrl,
  isRelativeOrPathOnly,
  isRelativeReference,
} from "../util/url.js";

// The checks behind a page's score. Each one is worth `weight` points and the
// weights add up to 100. To add a check, write it below and list it in CHECKS
// (tests/score.test.ts keeps the total at 100).

export type CheckContext = {
  meta: SocialMeta;
  /** The primary social image probe, or null when the page declares none. */
  image: ImageAudit | null;
  /** True when images were not validated (--no-images, or a remote image under --offline). */
  imagesSkipped: boolean;
  /** True when meta robots says noindex/none: missing card tags are not issues there. */
  noindex?: boolean;
};

export type CheckOutcome = {
  /** "skipped" leaves the check out of the total, for checks that do not apply to the page. */
  status: CheckStatus;
  /** Points earned. Defaults to the full weight on pass and 0 otherwise; required for partial. */
  earned?: number;
  /** Replaces the default label, e.g. to say which fallback tag was used. */
  label?: string;
};

export type CheckDefinition = {
  id: string;
  label: string;
  weight: number;
  /** Checks that need a decoded image are reported as skipped when images were not validated. */
  needsImage?: boolean;
  /**
   * True when the tag this check looks at is not on the page. On noindex pages
   * (404s, thank-you pages) a missing card tag is expected, so the check is
   * skipped instead of failed. Tags that are present are still checked.
   */
  absent?(ctx: CheckContext): boolean;
  evaluate(ctx: CheckContext): CheckOutcome;
};

const PASS: CheckOutcome = { status: "pass" };
const FAIL: CheckOutcome = { status: "fail" };
const passIf = (ok: boolean): CheckOutcome => (ok ? PASS : FAIL);

export const ogTitle: CheckDefinition = {
  id: "og-title",
  label: "og:title",
  weight: 15,
  absent: ({ meta }) => !meta.raw.openGraph["title"]?.[0],
  evaluate: ({ meta }) => {
    if (meta.raw.openGraph["title"]?.[0]) return PASS;
    if (meta.raw.titleTag) {
      return { status: "partial", earned: 8, label: "og:title (using <title> fallback)" };
    }
    return FAIL;
  },
};

export const ogDescription: CheckDefinition = {
  id: "og-description",
  label: "og:description",
  weight: 10,
  absent: ({ meta }) => !meta.raw.openGraph["description"]?.[0],
  evaluate: ({ meta }) => {
    if (meta.raw.openGraph["description"]?.[0]) return PASS;
    if (meta.raw.metaDescription) {
      return {
        status: "partial",
        earned: 5,
        label: "og:description (using meta description fallback)",
      };
    }
    return FAIL;
  },
};

export const ogImage: CheckDefinition = {
  id: "og-image",
  label: "og:image",
  weight: 15,
  absent: ({ meta }) => !hasOgImage(meta),
  evaluate: ({ meta }) => passIf(hasOgImage(meta)),
};

function hasOgImage(meta: SocialMeta): boolean {
  return !!(
    meta.raw.openGraph["image"]?.[0] ||
    meta.raw.openGraph["image:url"]?.[0] ||
    meta.raw.openGraph["image:secure_url"]?.[0]
  );
}

/** Image checks have nothing to look at when the page declares no social image. */
const noImage = ({ image }: CheckContext) => image === null;

export const imageReadable: CheckDefinition = {
  id: "image-readable",
  label: "Image loads as PNG, JPEG, or WebP",
  weight: 15,
  needsImage: true,
  absent: noImage,
  evaluate: ({ image }) => {
    const facts = imageFacts(image);
    if (isOversizedImage(image)) {
      return { status: "fail", label: `Image under ${MAX_IMAGE_BYTES / (1024 * 1024)} MB` };
    }
    if (!facts.decodedRaster) return FAIL;
    if (facts.isAvif) {
      return { status: "partial", earned: 8, label: "Image loads (AVIF has limited platform support)" };
    }
    if (isTooLargeForWhatsApp(image)) {
      return { status: "partial", earned: 10, label: `Image under ${WHATSAPP_MAX_IMAGE_BYTES / 1024} KB, or WhatsApp may skip it` };
    }
    return PASS;
  },
};

export const imageDimensions: CheckDefinition = {
  id: "image-dimensions",
  label: `Image large enough (${RECOMMENDED_IMAGE_WIDTH}x${RECOMMENDED_IMAGE_HEIGHT} recommended)`,
  weight: 10,
  needsImage: true,
  absent: noImage,
  evaluate: ({ image }) => {
    if (isLargeCardImage(image)) return PASS;
    if (!imageFacts(image).decodedRaster) return FAIL;
    const { width, height } = image as { width: number; height: number };
    // 1200x600, the size of GitHub's cards, looks the same almost everywhere.
    if (width >= RECOMMENDED_IMAGE_WIDTH * 0.95 && height >= RECOMMENDED_IMAGE_HEIGHT * 0.95) {
      return { status: "partial", earned: 8, label: `Image just under ${RECOMMENDED_IMAGE_WIDTH}x${RECOMMENDED_IMAGE_HEIGHT}` };
    }
    // Facebook still shows its large card from half the recommended size.
    if (width >= RECOMMENDED_IMAGE_WIDTH / 2 && height >= RECOMMENDED_IMAGE_HEIGHT / 2) {
      return { status: "partial", earned: 5, label: `Image smaller than ${RECOMMENDED_IMAGE_WIDTH}x${RECOMMENDED_IMAGE_HEIGHT}` };
    }
    return FAIL;
  },
};

export const imageAspectRatio: CheckDefinition = {
  id: "image-aspect-ratio",
  label: "Image aspect ratio near 1.91:1",
  weight: 5,
  needsImage: true,
  absent: noImage,
  evaluate: ({ image }) => {
    if (!imageFacts(image).decodedRaster || !image!.height) return FAIL;
    const ratio = image!.width! / image!.height!;
    return passIf(ratio >= MIN_IMAGE_ASPECT && ratio <= MAX_IMAGE_ASPECT);
  },
};

export const productionUrls: CheckDefinition = {
  id: "production-urls",
  label: "Full https:// URLs",
  weight: 10,
  // A page with no og:url, canonical or image URLs has nothing to check here;
  // the missing tags already cost points in their own checks.
  evaluate: ({ meta }) =>
    socialUrls(meta).length === 0 ? { status: "skipped" } : passIf(hasProductionReadyUrls(meta)),
};

export const contentQuality: CheckDefinition = {
  id: "content-quality",
  label: "Title and description read well",
  weight: 5,
  // On a noindex page the <title> alone is not card text anyone will see in a share.
  absent: ({ meta }) => !meta.raw.openGraph["title"]?.[0] && !meta.raw.openGraph["description"]?.[0],
  evaluate: ({ meta, noindex }) => {
    const { title, description } = noindex
      ? {
          title: meta.raw.openGraph["title"]?.[0]?.trim() || null,
          description: meta.raw.openGraph["description"]?.[0]?.trim() || null,
        }
      : cardText(meta);
    if (!title && !description) return { status: "skipped" };
    const issues = contentIssues(meta, { ogOnly: noindex });
    if (issues.length === 0) return PASS;
    if (issues.some((i) => i.code.endsWith("-placeholder"))) {
      return { status: "fail", label: "Title or description is template text" };
    }
    return { status: "partial", earned: 3, label: "Title or description length needs work" };
  },
};

export const twitterCard: CheckDefinition = {
  id: "twitter-card",
  label: "Valid twitter:card",
  weight: 5,
  absent: ({ meta }) => !meta.twitterCard,
  evaluate: ({ meta, image, imagesSkipped }) => {
    if (!isValidTwitterCard(meta.twitterCard)) return FAIL;
    const card = meta.twitterCard!.trim().toLowerCase();
    if (card === "summary" && !imagesSkipped && isLargeCardImage(image)) {
      return {
        status: "partial",
        earned: 3,
        label: 'twitter:card is "summary" (small thumbnail) though the image suits summary_large_image',
      };
    }
    return PASS;
  },
};

export const canonical: CheckDefinition = {
  id: "canonical",
  label: "Canonical link",
  weight: 5,
  absent: ({ meta }) => !meta.canonical,
  evaluate: ({ meta }) => passIf(!!meta.canonical),
};

/** Core tags that should appear at most once per page. */
export const DUPLICATE_KEYS = [
  ["openGraph", "title"],
  ["openGraph", "description"],
  ["openGraph", "image"],
  ["twitter", "card"],
  ["links", "canonical"],
] as const satisfies ReadonlyArray<readonly ["openGraph" | "twitter" | "links", string]>;

export function findDuplicateCoreTags(meta: SocialMeta): string[] {
  const dupes: string[] = [];
  for (const [bucket, key] of DUPLICATE_KEYS) {
    if ((meta.raw[bucket][key]?.length ?? 0) > 1) {
      dupes.push(bucket === "links" ? key : `${bucket === "openGraph" ? "og" : "twitter"}:${key}`);
    }
  }
  return dupes;
}

export const noDuplicateCoreTags: CheckDefinition = {
  id: "no-duplicate-core-tags",
  label: "No duplicate core tags",
  weight: 5,
  evaluate: ({ meta }) => passIf(findDuplicateCoreTags(meta).length === 0),
};

/** Every check, in report order. */
export const CHECKS: readonly CheckDefinition[] = [
  ogTitle,
  ogDescription,
  ogImage,
  imageReadable,
  imageDimensions,
  imageAspectRatio,
  productionUrls,
  twitterCard,
  contentQuality,
  canonical,
  noDuplicateCoreTags,
];

function imageFacts(image: ImageAudit | null) {
  const isSvg = !!image && (image.format === "svg" || image.contentType === "image/svg+xml");
  const isAvif = !!image && (image.format === "avif" || image.contentType === "image/avif");
  const decodedRaster = !!image && image.found && !!image.width && !!image.height && !isSvg;
  return { isSvg, isAvif, decodedRaster };
}

/** Over the size most platforms accept, so the card shows without its image. */
export function isOversizedImage(image: ImageAudit | null): boolean {
  return (image?.sizeBytes ?? 0) > MAX_IMAGE_BYTES;
}

/** Loads everywhere else, but WhatsApp often shows the card without it. */
export function isTooLargeForWhatsApp(image: ImageAudit | null): boolean {
  return (image?.sizeBytes ?? 0) > WHATSAPP_MAX_IMAGE_BYTES;
}

function isLargeCardImage(image: ImageAudit | null): boolean {
  return (
    imageFacts(image).decodedRaster &&
    image!.width! >= RECOMMENDED_IMAGE_WIDTH &&
    image!.height! >= MIN_LARGE_IMAGE_HEIGHT
  );
}

function socialImageUrls(meta: SocialMeta): string[] {
  return [
    ...(meta.raw.openGraph["image"] ?? []),
    ...(meta.raw.openGraph["image:url"] ?? []),
    ...(meta.raw.openGraph["image:secure_url"] ?? []),
    ...(meta.raw.twitter["image"] ?? []),
    ...(meta.raw.twitter["image:src"] ?? []),
  ];
}

function socialUrls(meta: SocialMeta): string[] {
  return [meta.url, meta.canonical, ...socialImageUrls(meta)].filter((u): u is string => !!u);
}

function hasProductionReadyUrls(meta: SocialMeta): boolean {
  const imageUrls = socialImageUrls(meta);
  if (socialUrls(meta).length === 0) return false;

  if (
    meta.url &&
    (isLocalhostUrl(meta.url) ||
      isRelativeOrPathOnly(meta.url) ||
      isDataUrl(meta.url) ||
      isPlaceholderUrl(meta.url))
  ) {
    return false;
  }
  if (
    meta.canonical &&
    (isLocalhostUrl(meta.canonical) ||
      isRelativeOrPathOnly(meta.canonical) ||
      isDataUrl(meta.canonical) ||
      isPlaceholderUrl(meta.canonical))
  ) {
    return false;
  }

  for (const u of imageUrls) {
    if (
      isRelativeReference(u) ||
      !isHttpUrl(u) ||
      isLocalhostUrl(u) ||
      /^http:\/\//i.test(u) ||
      isDataUrl(u) ||
      isPlaceholderUrl(u)
    ) {
      return false;
    }
  }

  return true;
}
