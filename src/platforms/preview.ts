import { issue } from "../codes.js";
import type {
  ImageAudit,
  PlatformField,
  PlatformImage,
  PlatformPreview,
  SocialMeta,
} from "../types.js";
import {
  RULES,
  type DescriptionSource,
  type ImageDims,
  type ImageSource,
  type PlatformRule,
  type PreviewCtx,
  type TitleSource,
} from "./rules.js";

/** Build approximate link previews for all supported platforms. */
export function platformPreviews(
  meta: SocialMeta,
  image: ImageAudit | null,
  images?: ImageAudit[],
): PlatformPreview[] {
  return RULES.map((rule) => applyRule(rule, meta, image, images));
}

function applyRule(
  rule: PlatformRule,
  meta: SocialMeta,
  image: ImageAudit | null,
  images?: ImageAudit[],
): PlatformPreview {
  const title = pickTitle(meta, rule.titleChain, rule.titleLimit);
  const description =
    rule.descChain == null
      ? emptyField()
      : pickDescription(meta, rule.descChain, rule.descLimit ?? 200);
  const dims = typeof rule.dims === "function" ? rule.dims(meta) : rule.dims;
  const { img, probe, imageUnchecked } = pickImage(meta, image, images, rule.imageChain, dims);
  const ctx: PreviewCtx = { meta, image: probe, title, description, img, imageUnchecked };
  return {
    platform: rule.platform,
    label: rule.label,
    cardLayout: rule.layout(ctx),
    title,
    description,
    image: img,
    url: meta.url,
    siteName: meta.siteName,
    warnings: [...(rule.extraWarnings?.(ctx) ?? []), ...truncationWarnings(rule.label, title)],
  };
}

function truncationWarnings(label: string, title: PlatformField) {
  if (!title.truncated) return [];
  return [issue("platform-title-truncated", `${label} cuts the title off at about ${title.charLimit} characters: "${title.value}"`)];
}

function pickTitle(meta: SocialMeta, chain: TitleSource[], limit: number): PlatformField {
  for (const source of chain) {
    const value = readTitle(meta, source);
    if (value) return truncate(value, source, limit);
  }
  return { value: null, source: null, truncated: false, charLimit: limit };
}

function pickDescription(
  meta: SocialMeta,
  chain: DescriptionSource[],
  limit: number,
): PlatformField {
  for (const source of chain) {
    const value = readDescription(meta, source);
    if (value) return truncate(value, source, limit);
  }
  return { value: null, source: null, truncated: false, charLimit: limit };
}

function readTitle(meta: SocialMeta, source: TitleSource): string | null {
  if (source === "og:title") return meta.raw.openGraph["title"]?.[0] ?? null;
  if (source === "twitter:title") return meta.raw.twitter["title"]?.[0] ?? null;
  return meta.raw.titleTag;
}

function readDescription(meta: SocialMeta, source: DescriptionSource): string | null {
  if (source === "og:description") return meta.raw.openGraph["description"]?.[0] ?? null;
  if (source === "twitter:description") return meta.raw.twitter["description"]?.[0] ?? null;
  return meta.raw.metaDescription;
}

function truncate(value: string, source: string, limit: number): PlatformField {
  const trimmed = value.trim();
  const chars = Array.from(trimmed);
  if (chars.length <= limit) {
    return { value: trimmed, source, truncated: false, charLimit: limit };
  }
  return {
    value: chars.slice(0, Math.max(0, limit - 1)).join("") + "…",
    source,
    truncated: true,
    charLimit: limit,
  };
}

function emptyField(): PlatformField {
  return { value: null, source: null, truncated: false, charLimit: null };
}

function pickImage(
  meta: SocialMeta,
  primaryImage: ImageAudit | null,
  images: ImageAudit[] | undefined,
  chain: ImageSource[],
  dims: ImageDims,
): { img: PlatformImage; probe: ImageAudit | null; imageUnchecked: boolean } {
  let chosenSource: ImageSource | null = null;
  let url: string | null = null;
  for (const source of chain) {
    const v =
      source === "og:image"
        ? (meta.raw.openGraph["image"]?.[0] ??
          meta.raw.openGraph["image:url"]?.[0] ??
          meta.raw.openGraph["image:secure_url"]?.[0])
        : (meta.raw.twitter["image"]?.[0] ?? meta.raw.twitter["image:src"]?.[0]);
    if (v) {
      chosenSource = source;
      url = v;
      break;
    }
  }

  const probe = !url
    ? null
    : images !== undefined
      ? (images.find((i) => i.source === url) ?? null)
      : primaryImage;

  if (!url) {
    return {
      img: { url: null, source: null, meetsMinimum: false, rendersAsLarge: false },
      probe: null,
      imageUnchecked: false,
    };
  }

  const skippedProbe =
    probe === null ||
    (!probe.found &&
      probe.warnings.some((w) => w.code === "og-image-offline" || w.code === "og-image-fetch-error"));

  if (skippedProbe) {
    // Image validation was skipped (--no-images, --offline remote, or transient network error);
    // assume present URL is usable and avoid false size warnings.
    return {
      img: { url, source: chosenSource, meetsMinimum: true, rendersAsLarge: false },
      probe,
      imageUnchecked: true,
    };
  }

  const isRaster = probe.format !== "svg" && probe.contentType !== "image/svg+xml";
  const decoded = probe.found && probe.width !== null && probe.height !== null && isRaster;
  const meetsMinimum = decoded && probe.width! >= dims.minW && probe.height! >= dims.minH;
  const rendersAsLarge = decoded && probe.width! >= dims.largeW && probe.height! >= dims.largeH;

  return {
    img: { url, source: chosenSource, meetsMinimum, rendersAsLarge },
    probe,
    imageUnchecked: false,
  };
}
