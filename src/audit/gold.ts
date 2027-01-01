import type { AuditReport, Gold } from "../types.js";

// Gold is a level above 100, not part of the score: the link preview is perfect,
// and the alt text, structured data, sitemap and robots.txt are in order too.

/** The warning codes that stand between 100 points and Gold, with a short name for each. */
export const GOLD_CODES: Readonly<Record<string, string>> = {
  "og-image-alt-missing": "image alt text",
  "og-image-dimensions-mismatch": "the declared image size",
  "jsonld-missing": "structured data",
  "jsonld-invalid": "structured data",
  "jsonld-missing-fields": "structured data",
  "sitemap-missing": "a sitemap",
  "robots-txt-missing": "a robots.txt",
  "robots-blocks-all": "search and AI access",
  "robots-blocks-ai-search": "search and AI access",
  "robots-blocks-page": "search and AI access",
  "meta-robots-noindex": "search and AI access",
  "x-robots-tag-noindex": "search and AI access",
  "meta-robots-nosnippet": "search and AI access",
  "x-robots-tag-nosnippet": "search and AI access",
};

type GoldInput = {
  summary: Pick<AuditReport["summary"], "minScore" | "coverage" | "pagesScanned">;
  pages: { notScored?: string; warnings: { code: string }[] }[];
  discoverability?: { robotsTxt: { unreadable?: boolean }; warnings: { code: string }[] };
};

/**
 * Whether every scored page has Gold, and the codes still to fix. Undefined below 100 points,
 * or when something could not be checked, because then nobody knows.
 */
export function goldStatus({ summary, pages, discoverability }: GoldInput): Gold | undefined {
  if (summary.pagesScanned === 0 || summary.minScore < 100 || summary.coverage < 100) return undefined;
  if (!discoverability || discoverability.robotsTxt.unreadable) return undefined;
  const scoredPages = pages.filter((p) => !p.notScored);
  const found = new Set([...scoredPages, discoverability].flatMap((part) => part.warnings.map((w) => w.code)));
  const missing = Object.keys(GOLD_CODES).filter((code) => found.has(code));
  return { earned: missing.length === 0, missing };
}

/** What is left to fix, in words: "image alt text and a sitemap". */
export function goldGaps(gold: Gold): string[] {
  return [...new Set(gold.missing.map((code) => GOLD_CODES[code] ?? code))];
}
