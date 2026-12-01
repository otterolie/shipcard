import { isValidTwitterCard } from "../meta/twitter-card.js";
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
    layout: ({ img }) => cardLayoutBasic(img, "none"),
    extraWarnings: ({ title, img }) => {
      const w: Warning[] = [];
      if (!title.value) w.push(missing("og:title", "warning"));
      if (!img.url) w.push(missing("og:image", "warning"));
      if (img.url && !img.meetsMinimum) {
        w.push({
          severity: "warning",
          code: "meta-image-too-small",
          message: "Meta requires an image of at least 200x200; smaller or broken images fall back to text-only.",
        });
      } else if (img.url && !img.rendersAsLarge) {
        w.push({
          severity: "info",
          code: "meta-image-small-card",
          message: "Meta uses a small thumbnail card below 600x315.",
        });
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
    dims: { minW: 200, minH: 200, largeW: 1200, largeH: 200 },
    layout: ({ img }) => cardLayoutBasic(img, "none"),
    extraWarnings: ({ title, img }) => {
      const w: Warning[] = [];
      if (!title.value) w.push(missing("og:title", "warning"));
      if (!img.url) {
        w.push({
          severity: "warning",
          code: "linkedin-no-image",
          message: "LinkedIn renders a text-only card without og:image.",
        });
      } else if (!img.rendersAsLarge) {
        w.push({
          severity: "warning",
          code: "linkedin-image-too-small",
          message: "LinkedIn recommends at least 1200x627 for the large card layout.",
        });
      }
      w.push({
        severity: "info",
        code: "linkedin-cache",
        message: "LinkedIn caches link previews for about 7 days (use Post Inspector to refresh).",
      });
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
        : { minW: 144, minH: 144, largeW: 9999, largeH: 9999 },
    layout: ({ meta, img }) => cardLayoutForX(declaredXCard(meta), img),
    extraWarnings: ({ meta, img }) => {
      const card = declaredXCard(meta);
      const w: Warning[] = [];
      if (!card) {
        w.push({
          severity: "warning",
          code: "x-missing-card",
          message: 'X expects twitter:card ("summary_large_image" or "summary").',
        });
      } else if (!isValidTwitterCard(card)) {
        w.push({
          severity: "warning",
          code: "x-unknown-card",
          message: `twitter:card="${card}" is not a valid X card type.`,
        });
      }
      if (card === "summary_large_image" && img.url && !img.meetsMinimum) {
        w.push({
          severity: "warning",
          code: "x-image-too-small",
          message: "summary_large_image requires a valid raster image of at least 300x157.",
        });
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
    extraWarnings: ({ title, img }) => {
      const w: Warning[] = [];
      if (!title.value) w.push(missing("og:title", "warning"));
      if (!img.url) {
        w.push({
          severity: "warning",
          code: "pinterest-no-image",
          message: "Pinterest requires og:image to render a pin preview.",
        });
      } else if (!img.rendersAsLarge) {
        w.push({
          severity: "warning",
          code: "pinterest-image-not-vertical",
          message: "Pinterest prefers tall 2:3 images (around 1000x1500).",
        });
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
      if (!title.value) w.push(missing("og:title", "warning"));
      if (!description.value) w.push(missing("og:description", "info"));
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
      const wantsLarge = meta.twitterCard?.toLowerCase() === "summary_large_image";
      if (img.url && img.meetsMinimum) return wantsLarge ? "large" : "inline";
      return title.value ? "inline" : "none";
    },
    extraWarnings: ({ meta, title, img }) => {
      const w: Warning[] = [];
      if (!title.value) w.push(missing("og:title", "warning"));
      const wantsLarge = meta.twitterCard?.toLowerCase() === "summary_large_image";
      if (img.url && !wantsLarge) {
        w.push({
          severity: "info",
          code: "discord-small-embed",
          message: 'Set twitter:card="summary_large_image" for a full-width Discord embed image.',
        });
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
    dims: { minW: 300, minH: 200, largeW: 1200, largeH: 630 },
    layout: ({ img, title }) => (img.url && img.meetsMinimum ? "large" : title.value ? "inline" : "none"),
    extraWarnings: ({ title, img, image }) => {
      const w: Warning[] = [];
      if (!title.value) w.push(missing("og:title", "warning"));
      if (img.url && image?.sizeBytes && image.sizeBytes > 600 * 1024) {
        w.push({
          severity: "warning",
          code: "whatsapp-image-too-large",
          message: "WhatsApp prefers og:image under 600 KB; larger files may fail to preview.",
        });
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
    dims: { minW: 300, minH: 200, largeW: 1200, largeH: 630 },
    layout: ({ meta, img, title, description }) => {
      if (!img.url) return title.value || description.value ? "inline" : "none";
      const wantsLarge = meta.twitterCard?.toLowerCase() === "summary_large_image";
      return wantsLarge && img.rendersAsLarge ? "large" : "summary";
    },
    extraWarnings: ({ title }) => (title.value ? [] : [missing("og:title", "warning")]),
  },
  {
    platform: "bluesky",
    label: "Bluesky",
    titleChain: OG_TW_TITLE,
    titleLimit: 80,
    descChain: OG_TW_DESC,
    descLimit: 200,
    imageChain: OG_TW_IMG,
    dims: { minW: 400, minH: 400, largeW: 1200, largeH: 630 },
    layout: ({ img, title }) =>
      img.url ? (img.rendersAsLarge ? "large" : "summary") : title.value ? "inline" : "none",
    extraWarnings: ({ title }) => (title.value ? [] : [missing("og:title", "warning")]),
  },
  {
    platform: "mastodon",
    label: "Mastodon",
    titleChain: OG_TW_TITLE,
    titleLimit: 80,
    descChain: OG_TW_DESC,
    descLimit: 200,
    imageChain: OG_TW_IMG,
    dims: { minW: 300, minH: 200, largeW: 1200, largeH: 630 },
    layout: ({ img, title, description }) =>
      img.url ? (img.rendersAsLarge ? "large" : "summary") : title.value || description.value ? "inline" : "none",
    extraWarnings: ({ title }) => {
      const w: Warning[] = [];
      if (!title.value) w.push(missing("og:title", "warning"));
      w.push({
        severity: "info",
        code: "mastodon-cache",
        message: "Mastodon instances cache link previews after first fetch.",
      });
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
    extraWarnings: ({ title, img }) => {
      const w: Warning[] = [];
      if (!title.value) w.push(missing("og:title", "warning"));
      if (img.url && !img.meetsMinimum) {
        w.push({
          severity: "info",
          code: "imessage-image-small",
          message: "iMessage prefers images of at least 144x144.",
        });
      }
      return w;
    },
  },
];

function declaredXCard(meta: SocialMeta): string | null {
  return meta.twitterCard?.trim().toLowerCase() || null;
}

function cardLayoutBasic(image: PlatformImage, empty: CardLayout): CardLayout {
  if (!image.url) return empty;
  if (image.rendersAsLarge) return "large";
  return image.meetsMinimum ? "summary" : "none";
}

function cardLayoutForX(declaredCard: string | null, image: PlatformImage): CardLayout {
  if (!image.url) return "none";
  if (declaredCard === "summary_large_image" && image.meetsMinimum) return "large";
  return "summary";
}

function missing(name: string, severity: Warning["severity"]): Warning {
  return {
    severity,
    code: `platform-missing-${name.replace(/:/g, "-")}`,
    message: `${name} is missing.`,
  };
}
