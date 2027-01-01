import type { Severity, Warning } from "./types.js";

// Every warning shipcard can report. The severity here is the only place a
// code's severity is set, and `fix` travels with each warning as its `hint`,
// so a person or an agent reading the report knows what to change.
// docs/warning-codes.md is generated from this table (`npm run docs`).

export type CodeInfo = {
  severity: Severity;
  /** What the code means, in one sentence. */
  about: string;
  /** What to change, in one sentence. */
  fix: string;
};

export const CODES = {
  // Core tags
  "missing-og-title": {
    severity: "warning",
    about: "The page has no og:title, so platforms fall back to <title> or show nothing.",
    fix: 'Add <meta property="og:title" content="..."> to <head>.',
  },
  "missing-og-description": {
    severity: "warning",
    about: "The page has no og:description, so cards show no summary or a fallback.",
    fix: 'Add <meta property="og:description" content="..."> with a 50-200 character summary.',
  },
  "missing-og-image": {
    severity: "error",
    about: "The page has no og:image, so most platforms show a text-only card.",
    fix: 'Add <meta property="og:image" content="https://..."> pointing at a 1200x630 PNG or JPEG.',
  },
  "missing-twitter-card": {
    severity: "warning",
    about: "The page has no twitter:card, so X and Discord show a small card or none.",
    fix: 'Add <meta name="twitter:card" content="summary_large_image">.',
  },
  "invalid-twitter-card": {
    severity: "warning",
    about: "twitter:card has a value X does not recognise.",
    fix: 'Use "summary_large_image" (large image) or "summary" (thumbnail).',
  },
  "missing-canonical": {
    severity: "info",
    about: "The page has no canonical link, so crawlers may treat URL variants as separate pages.",
    fix: 'Add <link rel="canonical" href="https://..."> with the page\'s public URL.',
  },
  "duplicate-core-tags": {
    severity: "warning",
    about: "A core tag appears more than once, and platforms disagree on which copy wins.",
    fix: "Keep one og:title, og:description, og:image, twitter:card and canonical per page.",
  },
  "meta-too-late": {
    severity: "warning",
    about: "The social tags sit far into the HTML, past where some crawlers stop reading.",
    fix: "Move the og:* and twitter:* tags to the top of <head>, before large inline scripts or styles.",
  },
  "spa-client-only-shell": {
    severity: "warning",
    about: "The HTML looks like an empty client-rendered SPA shell; social crawlers do not execute JavaScript.",
    fix: "Set og:* and twitter:* tags in static HTML, SSR, prerendering, or edge middleware instead of client-side JS.",
  },
  "tags-only-for-some-apps": {
    severity: "warning",
    about: "The server sends card tags to some link checkers but not to ordinary requests, so apps it does not recognise show no card.",
    fix: "Send the same og:* and twitter:* tags to every visitor, not only to a list of known crawlers.",
  },
  "title-placeholder": {
    severity: "warning",
    about: "The card title is template text such as \"Vite App\" or \"Home\".",
    fix: "Write a title that names the page and the site, 10-70 characters.",
  },
  "description-placeholder": {
    severity: "warning",
    about: "The card description is template or placeholder text.",
    fix: "Write a 50-200 character summary of what the page offers.",
  },
  "title-length": {
    severity: "info",
    about: "The card title is very short or long enough to be cut off.",
    fix: "Aim for 3-70 characters (10-70 when you have more than a brand name).",
  },
  "description-length": {
    severity: "info",
    about: "The card description is very short or long enough to be cut off.",
    fix: "Aim for 50-200 characters.",
  },
  "description-same-as-title": {
    severity: "info",
    about: "The description repeats the title word for word.",
    fix: "Use the description to say something the title does not.",
  },
  "og-image-alt-missing": {
    severity: "info",
    about: "og:image has no alt text for screen readers on platforms that support it.",
    fix: 'Add <meta property="og:image:alt" content="..."> describing the image.',
  },
  "og-image-dimensions-mismatch": {
    severity: "warning",
    about: "og:image:width/height do not match the real image size.",
    fix: "Update og:image:width and og:image:height to the file's real size, or remove them.",
  },

  // URLs
  "og-url-localhost": {
    severity: "warning",
    about: "og:url points at localhost, which no crawler can reach.",
    fix: "Set og:url to the page's public https:// URL.",
  },
  "og-url-relative": {
    severity: "warning",
    about: "og:url is a relative path; crawlers need an absolute URL.",
    fix: "Set og:url to the page's full https:// URL.",
  },
  "canonical-localhost": {
    severity: "warning",
    about: "The canonical link points at localhost.",
    fix: "Set the canonical href to the page's public https:// URL.",
  },
  "canonical-relative": {
    severity: "warning",
    about: "The canonical link is a relative path; search engines expect an absolute URL.",
    fix: "Set the canonical href to the page's full https:// URL.",
  },
  "placeholder-url": {
    severity: "warning",
    about: "A social or canonical URL uses a placeholder domain (such as your-site.com) or bracketed template.",
    fix: "Replace the placeholder URL with your site's real public https:// URL.",
  },

  // Images
  "og-image-relative": {
    severity: "warning",
    about: "The image URL is relative; crawlers cannot resolve it.",
    fix: "Use an absolute https:// URL for the image.",
  },
  "og-image-localhost": {
    severity: "warning",
    about: "The image URL points at localhost.",
    fix: "Point the image at its public https:// URL.",
  },
  "og-image-insecure": {
    severity: "warning",
    about: "The image uses http://, which some platforms block.",
    fix: "Serve the image over https://.",
  },
  "og-image-data-uri": {
    severity: "warning",
    about: "The image is an inline data: URI; crawlers need a URL they can fetch.",
    fix: "Save the image as a file and reference it by https:// URL.",
  },
  "og-image-local-map": {
    severity: "info",
    about: "The production image URL was matched to a file in the build folder and checked there.",
    fix: "Nothing to fix. Re-run without --offline after deploying to check the live URL.",
  },
  "og-image-external-host": {
    severity: "info",
    about: "The image lives on another host and was fetched live.",
    fix: "Nothing to fix if the host is yours. Use --offline to skip remote fetches.",
  },
  "og-image-offline": {
    severity: "warning",
    about: "The image is remote and --offline skipped fetching it, so it was not checked.",
    fix: "Re-run without --offline (after deploying) to check it.",
  },
  "og-image-not-found": {
    severity: "error",
    about: "The image could not be found: no file at that path, the host does not exist, or the server answered with an HTTP error.",
    fix: "Make the og:image URL return the image with HTTP 200: fix the path, add the file, or allow it in CDN/WAF rules.",
  },
  "og-image-fetch-error": {
    severity: "warning",
    about: "The image could not be fetched because of a network error (DNS failure, timeout, refused connection), so it was not checked.",
    fix: "Check your network and the image host, then re-run. Before deploying, use --offline.",
  },
  "og-image-found-elsewhere": {
    severity: "warning",
    about: "The image is missing here but exists in another folder, so the wrong folder may have been scanned.",
    fix: "Point shipcard at the folder that holds both the HTML and the image.",
  },
  "og-image-unreadable": {
    severity: "error",
    about: "The image file exists but could not be decoded.",
    fix: "Re-export the image as PNG or JPEG.",
  },
  "og-image-bad-content-type": {
    severity: "error",
    about: "The server sent the image with a non-image content type.",
    fix: "Serve the file with an image/* Content-Type.",
  },
  "og-image-svg": {
    severity: "warning",
    about: "The image is an SVG, which most platforms do not render in cards.",
    fix: "Export a 1200x630 PNG or JPEG and use that instead.",
  },
  "og-image-avif": {
    severity: "warning",
    about: "The image is AVIF, which X, LinkedIn and others do not reliably render.",
    fix: "Use a PNG, JPEG or WebP version for og:image.",
  },
  "og-image-too-small": {
    severity: "warning",
    about: "The image is smaller than 1200x630, so platforms show a small card or none.",
    fix: "Use an image at least 1200x630.",
  },
  "og-image-aspect-ratio": {
    severity: "warning",
    about: "The image is far from the 1.91:1 card shape and will be cropped.",
    fix: "Use a 1200x630 (1.91:1) image.",
  },
  "og-image-too-large": {
    severity: "warning",
    about: "The image file is over 5 MB, which many platforms refuse.",
    fix: "Compress the image to well under 5 MB (under 600 KB also suits WhatsApp).",
  },

  // Platforms
  "platform-missing-og-title": {
    severity: "warning",
    about: "This platform has no title to show.",
    fix: 'Add <meta property="og:title" content="...">.',
  },
  "platform-missing-og-description": {
    severity: "info",
    about: "This platform has no description to show.",
    fix: 'Add <meta property="og:description" content="...">.',
  },
  "platform-missing-og-image": {
    severity: "warning",
    about: "This platform has no image to show.",
    fix: 'Add <meta property="og:image" content="https://...">.',
  },
  "meta-image-too-small": {
    severity: "warning",
    about: "Facebook and Instagram need at least 200x200, or they show a text-only card.",
    fix: "Use an image at least 1200x630.",
  },
  "meta-image-small-card": {
    severity: "info",
    about: "Facebook and Instagram show a small thumbnail below 600x315.",
    fix: "Use an image at least 1200x630 for the large card.",
  },
  "linkedin-no-image": {
    severity: "warning",
    about: "LinkedIn shows a text-only card without og:image.",
    fix: 'Add <meta property="og:image" content="https://...">.',
  },
  "linkedin-image-too-small": {
    severity: "warning",
    about: "LinkedIn uses the large layout only from about 1200x627.",
    fix: "Use an image at least 1200x630.",
  },
  "platform-title-truncated": {
    severity: "info",
    about: "This platform cuts the end off the title.",
    fix: "Put the words that matter first, or shorten the title. WhatsApp and iMessage have the lowest limit, about 60 characters.",
  },
  "linkedin-cache": {
    severity: "info",
    about: "LinkedIn caches previews for about 7 days.",
    fix: "After changing tags, refresh the preview in LinkedIn Post Inspector.",
  },
  "x-missing-card": {
    severity: "warning",
    about: "X needs twitter:card to show a card.",
    fix: 'Add <meta name="twitter:card" content="summary_large_image">.',
  },
  "x-unknown-card": {
    severity: "warning",
    about: "twitter:card has a value X does not recognise.",
    fix: 'Use "summary_large_image" or "summary".',
  },
  "x-image-too-small": {
    severity: "warning",
    about: "summary_large_image needs an image of at least 300x157.",
    fix: "Use an image at least 1200x630.",
  },
  "pinterest-no-image": {
    severity: "warning",
    about: "Pinterest needs og:image to make a pin.",
    fix: 'Add <meta property="og:image" content="https://...">.',
  },
  "pinterest-image-not-vertical": {
    severity: "info",
    about: "Pinterest favours tall 2:3 images; the 1.91:1 image other platforms want is shown smaller.",
    fix: "Nothing to fix unless Pinterest matters for this page; then provide a 1000x1500 image.",
  },
  "discord-small-embed": {
    severity: "info",
    about: "Discord shows a small embed image without summary_large_image.",
    fix: 'Set <meta name="twitter:card" content="summary_large_image">.',
  },
  "whatsapp-image-too-large": {
    severity: "warning",
    about: "WhatsApp often skips images over 600 KB.",
    fix: "Compress og:image below 600 KB.",
  },
  "mastodon-cache": {
    severity: "info",
    about: "Mastodon servers cache a preview the first time a link is shared.",
    fix: "Get the tags right before sharing; there is no way to refresh it remotely.",
  },
  "imessage-image-small": {
    severity: "info",
    about: "iMessage wants images of at least 144x144.",
    fix: "Use an image at least 1200x630.",
  },

  // Search and AI discoverability, per page
  "meta-robots-noindex": {
    severity: "warning",
    about: "meta robots says noindex, so search engines and AI search leave the page out.",
    fix: 'Remove noindex from <meta name="robots"> if this page should be found.',
  },
  "meta-robots-nosnippet": {
    severity: "warning",
    about: "nosnippet stops search engines quoting the page, which also keeps it out of AI answers.",
    fix: "Remove nosnippet unless the page should stay out of snippets and AI answers.",
  },
  "meta-robots-noai": {
    severity: "info",
    about: "noai/noimageai ask AI tools not to use the page; few crawlers honour them.",
    fix: "Keep it if intended. To block AI training reliably, disallow training crawlers in robots.txt.",
  },
  "x-robots-tag-noindex": {
    severity: "warning",
    about: "The HTTP X-Robots-Tag header says noindex, so search engines and AI search leave the page out.",
    fix: "Remove noindex from the server, CDN, or hosting X-Robots-Tag response header if this page should be indexed.",
  },
  "x-robots-tag-nosnippet": {
    severity: "warning",
    about: "The HTTP X-Robots-Tag header says nosnippet, stopping search engines and AI answers from quoting the page.",
    fix: "Remove nosnippet from the X-Robots-Tag response header unless snippets should be disabled.",
  },
  "robots-blocks-page": {
    severity: "warning",
    about: "robots.txt disallows this page path for search or AI search crawlers.",
    fix: "Remove or narrow the matching Disallow rule in robots.txt if this page should appear in search and AI answers.",
  },
  "jsonld-invalid": {
    severity: "warning",
    about: "A JSON-LD block is not valid JSON, so crawlers ignore it.",
    fix: 'Fix the JSON inside the <script type="application/ld+json"> block.',
  },
  "jsonld-missing": {
    severity: "info",
    about: "The page has no JSON-LD, which search and AI tools use to understand what it is about.",
    fix: "Add a JSON-LD block that describes the page, e.g. Organization, WebSite, Article or Product.",
  },
  "jsonld-missing-fields": {
    severity: "warning",
    about: "A JSON-LD Product, LocalBusiness, BreadcrumbList or home page WebSite lacks a property Google requires, so its rich result is not shown.",
    fix: "Add the listed properties to the JSON-LD block, using values that are visible on the page.",
  },
  "html-lang-missing": {
    severity: "info",
    about: "<html> has no lang attribute, so crawlers have to guess the language.",
    fix: 'Add the page language to <html>, e.g. <html lang="en">.',
  },

  // Search and AI discoverability, site-wide
  "robots-blocks-all": {
    severity: "error",
    about: "robots.txt blocks every crawler from the whole site.",
    fix: "Remove Disallow: / under User-agent: * unless the site should stay hidden.",
  },
  "robots-blocks-ai-search": {
    severity: "warning",
    about: "robots.txt blocks crawlers that search engines and AI assistants use to show and cite pages.",
    fix: "Allow these crawlers in robots.txt if the site should appear in their answers.",
  },
  "robots-blocks-ai-training": {
    severity: "info",
    about: "robots.txt blocks AI training crawlers. This does not affect search or AI answers.",
    fix: "Nothing to fix if this is intended.",
  },
  "robots-txt-missing": {
    severity: "info",
    about: "There is no robots.txt. Crawlers treat that as allow-all, but it is also where they look for the sitemap.",
    fix: "Add /robots.txt with a Sitemap: line.",
  },
  "robots-sitemap-missing": {
    severity: "info",
    about: "robots.txt does not point crawlers to a sitemap.",
    fix: "Add a line like Sitemap: https://example.com/sitemap.xml to robots.txt.",
  },
  "sitemap-missing": {
    severity: "warning",
    about: "No sitemap was found, so crawlers can only find pages by following links.",
    fix: "Publish /sitemap.xml listing every public page and reference it in robots.txt.",
  },
  "sitemap-url-not-found": {
    severity: "warning",
    about: "The sitemap lists URLs that have no page or file in the build, so crawlers will hit 404s.",
    fix: "Remove these URLs from the sitemap or restore the pages. If a server or rewrite answers them, suppress this code for those paths under overrides in shipcard.config.json.",
  },
  "sitemap-url-noindex": {
    severity: "warning",
    about: "The sitemap asks search engines to index pages that say noindex.",
    fix: "Remove these URLs from the sitemap, or remove noindex if the pages should be found.",
  },
  "sitemap-url-not-canonical": {
    severity: "warning",
    about: "The sitemap lists URLs whose page names a different canonical URL, which sends search engines mixed signals.",
    fix: "List the canonical URL in the sitemap, or correct the canonical link on the page.",
  },
  "sitemap-pages-missing": {
    severity: "info",
    about: "Some indexable pages are not in the sitemap, so crawlers find them more slowly.",
    fix: "Add these pages to the sitemap, or mark them noindex if they should stay out of search.",
  },
  "llms-txt-broken-link": {
    severity: "warning",
    about: "llms.txt links to pages on this site that are not in the build.",
    fix: "Update or remove these links in llms.txt.",
  },
  "llms-txt-missing": {
    severity: "info",
    about: "There is no /llms.txt, the short Markdown guide LLM tools read to understand a site.",
    fix: "Add /llms.txt with a # title, a > one-line summary, and ## sections listing key pages as [name](url) links.",
  },
  "llms-txt-invalid": {
    severity: "warning",
    about: "llms.txt exists but does not follow the llms.txt format.",
    fix: "Start with a # title, then a > summary, then ## sections of [name](url) links.",
  },

  // Site-wide
  "duplicate-site-title": {
    severity: "warning",
    about: "Several pages share the same title, so their cards look identical.",
    fix: "Give each page its own og:title.",
  },
  "duplicate-site-description": {
    severity: "warning",
    about: "Several pages share the same description.",
    fix: "Give each page its own og:description.",
  },
  "page-audit-failed": {
    severity: "error",
    about: "The page could not be read or parsed.",
    fix: "Check that the file is readable HTML; the message has the underlying error.",
  },
} as const satisfies Record<string, CodeInfo>;

export type WarningCode = keyof typeof CODES;

/** Create a warning with the catalogued severity and fix hint for `code`. */
export function issue(code: WarningCode, message: string): Warning {
  const info: CodeInfo = CODES[code];
  return { severity: info.severity, code, message, hint: info.fix };
}

export type CodeLookupEntry = { code: WarningCode; info: CodeInfo };
export type CodeLookupResult = {
  exact: CodeLookupEntry | null;
  matches: CodeLookupEntry[];
};

/** Look up a warning code by exact name or substring match across code, description and fix. */
export function lookupCode(query: string): CodeLookupResult {
  const needle = query.trim().toLowerCase();
  if (Object.hasOwn(CODES, needle)) {
    const code = needle as WarningCode;
    return { exact: { code, info: CODES[code] }, matches: [] };
  }
  const matches: CodeLookupEntry[] = [];
  for (const [code, info] of Object.entries(CODES) as Array<[WarningCode, CodeInfo]>) {
    if (
      code.toLowerCase().includes(needle) ||
      info.about.toLowerCase().includes(needle) ||
      info.fix.toLowerCase().includes(needle)
    ) {
      matches.push({ code, info });
    }
  }
  return { exact: null, matches };
}

/** Markdown reference for docs/warning-codes.md. */
export function renderCodesMarkdown(): string {
  const lines = [
    "# Warning codes",
    "",
    "Generated from `src/codes.ts` by `npm run docs`. Do not edit by hand.",
    "",
    "Every warning in a report has a stable `code`, a `severity` (`error`, `warning` or `info`), a `message` with the",
    "page-specific detail, and a `hint` with the fix below.",
    "",
    "| Code | Severity | Meaning | Fix |",
    "| --- | --- | --- | --- |",
  ];
  for (const [code, info] of Object.entries(CODES) as Array<[string, CodeInfo]>) {
    const cell = (s: string) => s.replace(/\|/g, "\\|").replace(/</g, "&lt;");
    lines.push(`| \`${code}\` | ${info.severity} | ${cell(info.about)} | ${cell(info.fix)} |`);
  }
  return lines.join("\n") + "\n";
}
