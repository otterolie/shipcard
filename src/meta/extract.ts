import { Parser } from "htmlparser2";
import { CRAWLERS } from "../discovery/crawlers.js";
import type { SocialMeta } from "../types.js";
import { firstNonEmpty } from "../util/text.js";

const CORE_SOCIAL_KEYS = new Set([
  "og:title",
  "og:description",
  "og:image",
  "og:image:url",
  "og:image:secure_url",
  "twitter:card",
  "twitter:image",
  "twitter:image:src",
]);

/** Signals search and AI crawlers read besides the social tags. */
export type PageSignals = {
  /** The <html lang> value. */
  lang: string | null;
  /** Lowercased directives from <meta name="robots|googlebot|bingbot|...">, e.g. ["noindex", "nofollow"]. */
  robots: string[];
  /** Raw text of each <script type="application/ld+json"> block. */
  jsonLd: string[];
};

const ROBOTS_META_NAMES = new Set([
  "robots",
  ...CRAWLERS.filter((c) => c.purpose === "search").map((c) => c.token.toLowerCase()),
]);

/** Loading instructions for the browser. They say nothing about sharing and can fill 20 KB of a report. */
const RESOURCE_RELS = new Set(["stylesheet", "preload", "modulepreload", "prefetch", "preconnect", "dns-prefetch"]);

const SPA_ROOT_IDS = new Set(["root", "app", "__next", "svelte", "nuxt", "__nuxt"]);

export type MetaExtraction = {
  meta: SocialMeta;
  signals: PageSignals;
  /** UTF-8 byte offset where the last core social meta tag ends (0 if none). */
  lastSocialTagByte: number;
  /** True when the document contains a <meta http-equiv="refresh" content="...url=..."> redirect. */
  isRedirect: boolean;
  /** True when the document looks like an empty client-rendered SPA mount shell with no OG tags. */
  isSpaShell: boolean;
};

/**
 * Parse social and SEO metadata from an HTML document.
 * Scans the full document so misnested tags outside <head> are still found,
 * while ignoring <title> elements nested inside <svg>.
 */
export function extractMeta(html: string): SocialMeta {
  return extractMetaWithStats(html).meta;
}

/** Parse metadata along with crawler-relevant document stats (tag byte offset, redirect stub). */
export function extractMetaWithStats(html: string): MetaExtraction {
  const openGraph: Record<string, string[]> = {};
  const twitter: Record<string, string[]> = {};
  const links: Record<string, string[]> = {};
  let metaDescription: string | null = null;

  let svgDepth = 0;
  let templateDepth = 0;
  let noscriptDepth = 0;
  let inTitle = false;
  let titleDone = false;
  const titleParts: string[] = [];
  let lastSocialTagCharEnd = -1;
  let isRedirect = false;
  let lang: string | null = null;
  const robots: string[] = [];
  const jsonLd: string[] = [];
  let jsonLdParts: string[] | null = null;
  let inBody = false;
  let ignoredBodyDepth = 0;
  let visibleBodyChars = 0;
  let hasSpaRoot = false;
  let hasBundleScript = false;

  const parser = new Parser({
    onopentag(name, attribs) {
      if (name === "template") {
        templateDepth++;
        return;
      }
      if (templateDepth > 0) return;

      if (name === "noscript") {
        noscriptDepth++;
      }

      if (name === "body") {
        inBody = true;
        return;
      }

      if (inBody && (name === "script" || name === "style" || name === "noscript")) {
        ignoredBodyDepth++;
      }

      if (name === "div" && attribs.id && SPA_ROOT_IDS.has(attribs.id.trim().toLowerCase())) {
        hasSpaRoot = true;
      }

      if (name === "svg") {
        svgDepth++;
        return;
      }

      if (name === "html" && lang === null) {
        lang = attribs.lang?.trim() || null;
        return;
      }

      if (name === "script") {
        const type = (attribs.type || "").trim().toLowerCase();
        const mime = type.split(";")[0]?.trim() || "";
        if (mime === "application/ld+json") {
          jsonLdParts = [];
          return;
        }
        if (mime === "module" || (attribs.src && /\.(?:m?js|tsx?|jsx?)(?:[?#]|$)/i.test(attribs.src))) {
          hasBundleScript = true;
        }
        return;
      }

      if (name === "title" && svgDepth === 0 && !titleDone) {
        inTitle = true;
        return;
      }

      if (name === "meta") {
        const httpEquiv = (attribs["http-equiv"] || "").trim().toLowerCase();
        if (httpEquiv === "refresh" && noscriptDepth === 0 && typeof attribs.content === "string") {
          const delayMatch = attribs.content.trim().match(/^(\d+(?:\.\d+)?)\s*;/);
          const delaySeconds = delayMatch ? Number(delayMatch[1]) : 0;
          if (delaySeconds <= 10 && /\burl\s*=/i.test(attribs.content)) isRedirect = true;
        }

        const content = attribs.content;
        if (typeof content !== "string") return;
        const value = content.replace(/\s+/g, " ").trim();
        if (!value) return;

        const rawKeys = [attribs.property, attribs.name]
          .map((k) => (k || "").trim().toLowerCase())
          .filter(Boolean);
        const keys = rawKeys.length === 2 && rawKeys[0] === rawKeys[1] ? [rawKeys[0]] : rawKeys;
        if (keys.length === 0) return;

        for (const key of keys) {
          if (CORE_SOCIAL_KEYS.has(key) && parser.endIndex > lastSocialTagCharEnd) {
            lastSocialTagCharEnd = parser.endIndex;
          }

          if (ROBOTS_META_NAMES.has(key)) {
            robots.push(...value.toLowerCase().split(",").map((d) => d.trim()).filter(Boolean));
          } else if (key === "description" && metaDescription === null) {
            metaDescription = value;
          } else if (key.startsWith("og:")) {
            (openGraph[key.slice(3)] ||= []).push(value);
          } else if (key.startsWith("twitter:")) {
            (twitter[key.slice("twitter:".length)] ||= []).push(value);
          }
        }
        return;
      }

      if (name === "link") {
        const relAttr = (attribs.rel || "").trim().toLowerCase();
        const href = attribs.href?.trim();
        if (!relAttr || !href) return;
        for (const rel of relAttr.split(/\s+/)) {
          if (rel && !RESOURCE_RELS.has(rel)) (links[rel] ||= []).push(href);
        }
      }
    },
    ontext(text) {
      if (templateDepth > 0) return;
      if (inTitle) titleParts.push(text);
      else if (jsonLdParts) jsonLdParts.push(text);
      else if (inBody && ignoredBodyDepth === 0 && visibleBodyChars < 100) {
        visibleBodyChars += text.replace(/\s+/g, "").length;
      }
    },
    onclosetag(name) {
      if (name === "template" && templateDepth > 0) {
        templateDepth--;
        return;
      }
      if (templateDepth > 0) return;
      if (name === "noscript" && noscriptDepth > 0) {
        noscriptDepth--;
      }
      if (name === "body") {
        inBody = false;
      } else if (inBody && (name === "script" || name === "style" || name === "noscript") && ignoredBodyDepth > 0) {
        ignoredBodyDepth--;
      }
      if (name === "svg" && svgDepth > 0) {
        svgDepth--;
      } else if (name === "title" && inTitle) {
        inTitle = false;
        titleDone = true;
      } else if (name === "script" && jsonLdParts) {
        jsonLd.push(jsonLdParts.join(""));
        jsonLdParts = null;
      }
    },
  });

  parser.write(html);
  parser.end();

  const titleTag = titleParts.join("").replace(/\s+/g, " ").trim() || null;
  const lastSocialTagByte =
    lastSocialTagCharEnd >= 0
      ? Buffer.byteLength(html.slice(0, lastSocialTagCharEnd + 1), "utf8")
      : 0;
  const hasAnyOg = !!(
    openGraph["title"]?.[0] ||
    openGraph["image"]?.[0] ||
    openGraph["image:url"]?.[0] ||
    openGraph["image:secure_url"]?.[0]
  );
  const isSpaShell = hasSpaRoot && hasBundleScript && visibleBodyChars < 40 && !hasAnyOg;

  return {
    meta: {
      title: firstNonEmpty(openGraph["title"]?.[0], titleTag),
      description: firstNonEmpty(openGraph["description"]?.[0], metaDescription),
      image: firstNonEmpty(
        openGraph["image"]?.[0],
        openGraph["image:url"]?.[0],
        openGraph["image:secure_url"]?.[0],
        twitter["image"]?.[0],
        twitter["image:src"]?.[0],
      ),
      url: openGraph["url"]?.[0] ?? null,
      type: openGraph["type"]?.[0] ?? null,
      siteName: openGraph["site_name"]?.[0] ?? null,
      canonical: links["canonical"]?.[0] ?? null,
      twitterCard: twitter["card"]?.[0] ?? null,
      twitterTitle: twitter["title"]?.[0] ?? null,
      twitterDescription: twitter["description"]?.[0] ?? null,
      twitterImage: firstNonEmpty(twitter["image"]?.[0], twitter["image:src"]?.[0]),
      raw: { titleTag, metaDescription, openGraph, twitter, links },
    },
    signals: { lang, robots: [...new Set(robots)], jsonLd },
    lastSocialTagByte,
    isRedirect,
    isSpaShell,
  };
}
