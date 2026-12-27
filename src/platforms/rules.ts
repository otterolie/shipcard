import { issue, type WarningCode } from "../codes.js";
import {
  MIN_LARGE_IMAGE_HEIGHT,
  RECOMMENDED_IMAGE_WIDTH,
  WHATSAPP_MAX_IMAGE_BYTES,
} from "../limits.js";
import { isValidTwitterCard, normalizeTwitterCard } from "../meta/twitter-card.js";
import type {
  CardLayout,
  ImageAudit,
  Platform,
  PlatformField,
  PlatformImage,
  SocialMeta,
  Warning,
} from "../types.js";

// How each platform builds a link preview: which tags it reads and in what
// order, how much text it shows, and how big an image must be. To add a
// platform, add its Platform name in types.ts and an entry to RULES.

export type TitleSource = "og:title" | "twitter:title" | "<title>";
export type DescriptionSource = "og:description" | "twitter:description" | "meta description";
export type ImageSource = "og:image" | "twitter:image";
export type ImageDims = { minW: number; minH: number; largeW: number; largeH: number };

export type PreviewCtx = {
  meta: SocialMeta;
  image: ImageAudit | null;
  title: PlatformField;
  description: PlatformField;
  img: PlatformImage;
  imageUnchecked: boolean;
};

export type PlatformRule = {
  platform: Platform;
  label: string;
  titleChain: TitleSource[];
  titleLimit: number;
  descChain: DescriptionSource[] | null;
  descLimit?: number;
  imageChain: ImageSource[];
  /** Fixed sizes, or sizes that depend on the page (X changes them with twitter:card). */
  dims: ImageDims | ((meta: SocialMeta) => ImageDims);
  layout: (ctx: PreviewCtx) => CardLayout;
  extraWarnings?: (ctx: PreviewCtx) => Warning[];
};

const OG_TITLE: TitleSource[] = ["og:title", "<title>"];
const OG_TW_TITLE: TitleSource[] = ["og:title", "twitter:title", "<title>"];
const OG_DESC: DescriptionSource[] = ["og:description", "meta description"];
const OG_TW_DESC: DescriptionSource[] = ["og:description", "twitter:description", "meta description"];
const OG_IMG: ImageSource[] = ["og:image"];
const OG_TW_IMG: ImageSource[] = ["og:image", "twitter:image"];

/** One entry per platform, in the order previews are reported. */
export const RULES: PlatformRule[] = [
  {
    platform: "meta",
    label: "Meta (Facebook / IG)",
    titleChain: OG_TITLE,
    titleLimit: 88,
    descChain: OG_DESC,
    descLimit: 200,
    imageChain: OG_IMG,
    dims: { minW: 200, minH: 200, largeW: 600, largeH: 315 },
    layout: ({ img }) => cardLayoutBasic(img),
    extraWarnings: ({ title, img, imageUnchecked }) => {
      const w: Warning[] = [];
      if (!title.value) w.push(missing("og:title"));
      if (!img.url) w.push(missing("og:image"));
      if (!imageUnchecked) {
        if (img.url && !img.meetsMinimum) {
          w.push(issue("meta-image-too-small", "Meta requires an image of at least 200x200; smaller or broken images fall back to text-only."));
        } else if (img.url && !img.rendersAsLarge) {
          w.push(issue("meta-image-small-card", "Meta uses a small thumbnail card below 600x315."));
        }
      }
      return w;
    },
  },
  {
    platform: "linkedin",
    label: "LinkedIn",
    titleChain: OG_TITLE,
    titleLimit: 70,
    descChain: OG_DESC,
    descLimit: 256,
    imageChain: OG_IMG,
    dims: { minW: 200, minH: 200, largeW: RECOMMENDED_IMAGE_WIDTH, largeH: MIN_LARGE_IMAGE_HEIGHT },
    layout: ({ img }) => cardLayoutBasic(img),
    extraWarnings: ({ title, img, imageUnchecked }) => {
      const w: Warning[] = [];
      if (!title.value) w.push(missing("og:title"));
      if (!img.url) {
        w.push(issue("linkedin-no-image", "LinkedIn renders a text-only card without og:image."));
      } else if (!imageUnchecked && !img.rendersAsLarge) {
        w.push(issue("linkedin-image-too-small", "LinkedIn recommends at least 1200x627 for the large card layout."));
      }
      w.push(issue("linkedin-cache", "LinkedIn caches link previews for about 7 days (use Post Inspector to refresh)."));
      return w;
    },
  },
  {
    platform: "x",
    label: "X (Twitter)",
    titleChain: ["twitter:title", "og:title", "<title>"],
    titleLimit: 70,
    descChain: ["twitter:description", "og:description", "meta description"],
    descLimit: 200,
    imageChain: ["twitter:image", "og:image"],
    dims: (meta) =>
      declaredXCard(meta) === "summary_large_image"
        ? { minW: 300, minH: 157, largeW: 300, largeH: 157 }
        : { minW: 144, minH: 144, largeW: Infinity, largeH: Infinity },
    layout: ({ meta, img }) => cardLayoutForX(declaredXCard(meta), img),
    extraWarnings: ({ meta, img, imageUnchecked }) => {
      const card = declaredXCard(meta);
      const w: Warning[] = [];
      if (!card) {
        w.push(issue("x-missing-card", 'X expects twitter:card ("summary_large_image" or "summary").'));
      } else if (!isValidTwitterCard(card)) {
        w.push(issue("x-unknown-card", `twitter:card="${card}" is not a valid X card type.`));
      }
      if (!imageUnchecked && card === "summary_large_image" && img.url && !img.meetsMinimum) {
        w.push(issue("x-image-too-small", "summary_large_image requires a valid raster image of at least 300x157."));
      }
      return w;
    },
  },
  {
    platform: "pinterest",
    label: "Pinterest",
    titleChain: OG_TITLE,
    titleLimit: 100,
    descChain: OG_DESC,
    descLimit: 300,
    imageChain: OG_IMG,
    dims: { minW: 600, minH: 400, largeW: 1000, largeH: 1500 },
    layout: ({ img }) => (img.url ? (img.rendersAsLarge ? "large" : "summary") : "none"),
    extraWarnings: ({ title, img, imageUnchecked }) => {
      const w: Warning[] = [];
      if (!title.value) w.push(missing("og:title"));
      if (!img.url) {
        w.push(issue("pinterest-no-image", "Pinterest requires og:image to render a pin preview."));
      } else if (!imageUnchecked && !img.rendersAsLarge) {
        w.push(issue("pinterest-image-not-vertical", "Pinterest prefers tall 2:3 images (around 1000x1500)."));
      }
      return w;
    },
  },
  {
    platform: "slack",
    label: "Slack",
    titleChain: OG_TW_TITLE,
    titleLimit: 80,
    descChain: OG_TW_DESC,
    descLimit: 200,
    imageChain: OG_TW_IMG,
    dims: { minW: 1, minH: 1, largeW: 1, largeH: 1 },
    layout: ({ img, title, description }) =>
      img.url || title.value || description.value ? "inline" : "none",
    extraWarnings: ({ title, description }) => {
      const w: Warning[] = [];
      if (!title.value) w.push(missing("og:title"));
      if (!description.value) w.push(missing("og:description"));
      return w;
    },
  },
  {
    platform: "discord",
    label: "Discord",
    titleChain: OG_TW_TITLE,
    titleLimit: 256,
    descChain: OG_TW_DESC,
    descLimit: 350,
    imageChain: OG_TW_IMG,
    dims: { minW: 1, minH: 1, largeW: 1, largeH: 1 },
    layout: ({ meta, img, title }) => {
      const wantsLarge = declaredXCard(meta) === "summary_large_image";
      if (img.url && img.meetsMinimum) return wantsLarge ? "large" : "inline";
      return title.value ? "inline" : "none";
    },
    extraWarnings: ({ meta, title, img }) => {
      const w: Warning[] = [];
      if (!title.value) w.push(missing("og:title"));
      const wantsLarge = declaredXCard(meta) === "summary_large_image";
      if (img.url && !wantsLarge) {
        w.push(issue("discord-small-embed", 'Set twitter:card="summary_large_image" for a full-width Discord embed image.'));
      }
      return w;
    },
  },
  {
    platform: "whatsapp",
    label: "WhatsApp",
    titleChain: OG_TITLE,
    titleLimit: 60,
    descChain: OG_DESC,
    descLimit: 120,
    imageChain: OG_IMG,
    dims: { minW: 300, minH: 200, largeW: RECOMMENDED_IMAGE_WIDTH, largeH: MIN_LARGE_IMAGE_HEIGHT },
    layout: ({ img, title }) => (img.url && img.meetsMinimum ? "large" : title.value ? "inline" : "none"),
    extraWarnings: ({ title, img, image }) => {
      const w: Warning[] = [];
      if (!title.value) w.push(missing("og:title"));
      if (img.url && image?.sizeBytes && image.sizeBytes > WHATSAPP_MAX_IMAGE_BYTES) {
        w.push(issue("whatsapp-image-too-large", `WhatsApp prefers og:image under ${Math.round(WHATSAPP_MAX_IMAGE_BYTES / 1024)} KB; larger files may fail to preview.`));
      }
      return w;
    },
  },
  {
    platform: "telegram",
    label: "Telegram",
    titleChain: OG_TW_TITLE,
    titleLimit: 80,
    descChain: OG_TW_DESC,
    descLimit: 200,
    imageChain: OG_TW_IMG,
    dims: { minW: 300, minH: 200, largeW: RECOMMENDED_IMAGE_WIDTH, largeH: MIN_LARGE_IMAGE_HEIGHT },
    layout: ({ meta, img, title, description }) => {
      if (!img.url) return title.value || description.value ? "inline" : "none";
      const wantsLarge = declaredXCard(meta) === "summary_large_image";
      return wantsLarge && img.rendersAsLarge ? "large" : "summary";
    },
    extraWarnings: ({ title }) => (title.value ? [] : [missing("og:title")]),
  },
  {
    platform: "bluesky",
    label: "Bluesky",
    titleChain: OG_TW_TITLE,
    titleLimit: 80,
    descChain: OG_TW_DESC,
    descLimit: 200,
    imageChain: OG_TW_IMG,
    dims: { minW: 400, minH: 400, largeW: RECOMMENDED_IMAGE_WIDTH, largeH: MIN_LARGE_IMAGE_HEIGHT },
    layout: ({ img, title }) =>
      img.url ? (img.rendersAsLarge ? "large" : "summary") : title.value ? "inline" : "none",
    extraWarnings: ({ title }) => (title.value ? [] : [missing("og:title")]),
  },
  {
    platform: "mastodon",
    label: "Mastodon",
    titleChain: OG_TW_TITLE,
    titleLimit: 80,
    descChain: OG_TW_DESC,
    descLimit: 200,
    imageChain: OG_TW_IMG,
    dims: { minW: 300, minH: 200, largeW: RECOMMENDED_IMAGE_WIDTH, largeH: MIN_LARGE_IMAGE_HEIGHT },
    layout: ({ img, title, description }) =>
      img.url ? (img.rendersAsLarge ? "large" : "summary") : title.value || description.value ? "inline" : "none",
    extraWarnings: ({ title }) => {
      const w: Warning[] = [];
      if (!title.value) w.push(missing("og:title"));
      w.push(issue("mastodon-cache", "Mastodon instances cache link previews after first fetch."));
      return w;
    },
  },
  {
    platform: "imessage",
    label: "iMessage",
    titleChain: OG_TITLE,
    titleLimit: 60,
    descChain: null,
    imageChain: OG_IMG,
    dims: { minW: 144, minH: 144, largeW: 800, largeH: 800 },
    layout: ({ img, title }) => (img.url ? "summary" : title.value ? "inline" : "none"),
    extraWarnings: ({ title, img, imageUnchecked }) => {
      const w: Warning[] = [];
      if (!title.value) w.push(missing("og:title"));
      if (!imageUnchecked && img.url && !img.meetsMinimum) {
        w.push(issue("imessage-image-small", "iMessage prefers images of at least 144x144."));
      }
      return w;
    },
  },
];

const MISSING_TAG_CODE: Record<"og:title" | "og:description" | "og:image", WarningCode> = {
  "og:title": "platform-missing-og-title",
  "og:description": "platform-missing-og-description",
  "og:image": "platform-missing-og-image",
};

function declaredXCard(meta: SocialMeta): string | null {
  return normalizeTwitterCard(meta.twitterCard);
}

function cardLayoutBasic(image: PlatformImage): CardLayout {
  if (!image.url) return "none";
  if (image.rendersAsLarge) return "large";
  return image.meetsMinimum ? "summary" : "none";
}

function cardLayoutForX(declaredCard: string | null, image: PlatformImage): CardLayout {
  if (!image.url) return "none";
  if (declaredCard === "summary_large_image" && image.meetsMinimum) return "large";
  return "summary";
}

function missing(name: "og:title" | "og:description" | "og:image"): Warning {
  return issue(MISSING_TAG_CODE[name], `${name} is missing.`);
}
