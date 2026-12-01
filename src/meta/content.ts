import { DESCRIPTION_LENGTH, TITLE_LENGTH } from "../limits.js";
import type { SocialMeta } from "../types.js";

// Is the text in a card any good? Used by the content-quality check (score)
// and by the page warnings (hints), so both always agree.

export type ContentIssueCode =
  | "title-placeholder"
  | "description-placeholder"
  | "title-length"
  | "description-length"
  | "description-same-as-title";

export type ContentIssue = { code: ContentIssueCode; message: string };

/** Titles and descriptions that templates and frameworks ship with (compared lowercased). */
const PLACEHOLDERS = new Set([
  "app",
  "astro",
  "create next app",
  "description",
  "document",
  "gatsby",
  "hello world",
  "home",
  "homepage",
  "index",
  "my app",
  "my site",
  "my website",
  "new app",
  "next.js",
  "nuxt",
  "page description",
  "page title",
  "react app",
  "remix",
  "sveltekit",
  "title",
  "untitled",
  "untitled document",
  "vite + lit",
  "vite + preact",
  "vite + react",
  "vite + react + ts",
  "vite + svelte",
  "vite + svelte + ts",
  "vite + vue",
  "vite + vue + ts",
  "vite app",
  "website",
  "welcome to astro",
  "your page description",
  "your page title",
  "undefined",
  "null",
]);

/** Text that is clearly unfinished wherever it appears. */
const UNFINISHED =
  /lorem ipsum|\btodo\b|^\[.*\]$|\[(?:page title|what this page offers|what the image shows|your[- ]?(?:title|description|site|domain))[^\]]*\]/i;

export function isPlaceholderText(value: string): boolean {
  const text = value.trim().toLowerCase();
  return PLACEHOLDERS.has(text) || UNFINISHED.test(text);
}

/** The title and description a card would show: og:* first, then the HTML fallbacks. */
export function cardText(meta: SocialMeta): { title: string | null; description: string | null } {
  const title = meta.raw.openGraph["title"]?.[0]?.trim() || meta.raw.titleTag?.trim() || null;
  const description =
    meta.raw.openGraph["description"]?.[0]?.trim() || meta.raw.metaDescription?.trim() || null;
  return { title, description };
}

export function contentIssues(meta: SocialMeta): ContentIssue[] {
  const { title, description } = cardText(meta);
  const issues: ContentIssue[] = [];

  if (title) {
    if (isPlaceholderText(title)) {
      issues.push({ code: "title-placeholder", message: `The title "${title}" looks like template text.` });
    } else if (title.length < TITLE_LENGTH.min || title.length > TITLE_LENGTH.max) {
      issues.push({
        code: "title-length",
        message: `The title is ${title.length} characters; ${TITLE_LENGTH.min}-${TITLE_LENGTH.max} reads well on every platform.`,
      });
    }
  }

  if (description) {
    if (isPlaceholderText(description)) {
      issues.push({
        code: "description-placeholder",
        message: `The description "${description}" looks like template text.`,
      });
    } else if (
      description.length < DESCRIPTION_LENGTH.min ||
      description.length > DESCRIPTION_LENGTH.max
    ) {
      issues.push({
        code: "description-length",
        message: `The description is ${description.length} characters; ${DESCRIPTION_LENGTH.min}-${DESCRIPTION_LENGTH.max} fits most cards without being cut.`,
      });
    }
    if (title && description.toLowerCase() === title.toLowerCase()) {
      issues.push({
        code: "description-same-as-title",
        message: "The description repeats the title, so the card says the same thing twice.",
      });
    }
  }

  return issues;
}
