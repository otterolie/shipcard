import type { WarningCode } from "./codes.js";

export type Severity = "info" | "warning" | "error";

export type Warning = {
  severity: Severity;
  /** Stable identifier; see docs/warning-codes.md. */
  code: string;
  /** What is wrong on this page, with the specific values. */
  message: string;
  /** How to fix it, from the code catalogue in src/codes.ts. */
  hint?: string;
};

export type SiteWarning = Warning & {
  pages: string[];
};

export type SkippedPage = {
  path: string;
  /**
   * "ignored": matched --ignore. "redirect": a meta-refresh stub. "not-html": a
   * sitemap URL that answered with another Content-Type, e.g. /llms.txt.
   */
  reason: "ignored" | "redirect" | "not-html";
};

export type SocialMeta = {
  title: string | null;
  description: string | null;
  image: string | null;
  url: string | null;
  type: string | null;
  siteName: string | null;
  canonical: string | null;
  twitterCard: string | null;
  twitterTitle: string | null;
  twitterDescription: string | null;
  twitterImage: string | null;
  raw: {
    titleTag: string | null;
    metaDescription: string | null;
    openGraph: Record<string, string[]>;
    twitter: Record<string, string[]>;
    links: Record<string, string[]>;
  };
};

export type ImageAudit = {
  source: string;
  resolvedSource: string;
  found: boolean;
  external: boolean;
  contentType: string | null;
  width: number | null;
  height: number | null;
  sizeBytes: number | null;
  format: string | null;
  warnings: Warning[];
};

export type CheckStatus = "pass" | "partial" | "fail" | "skipped";

export type CheckResult = {
  id: string;
  label: string;
  passed: boolean;
  status: CheckStatus;
  weight: number;
  earned: number;
};

export type PageStatus = "pass" | "warn" | "fail";

export const PLATFORMS = [
  "meta",
  "linkedin",
  "x",
  "pinterest",
  "slack",
  "discord",
  "whatsapp",
  "telegram",
  "bluesky",
  "mastodon",
  "imessage",
] as const;

export type Platform = (typeof PLATFORMS)[number];

export const OUTPUT_FORMATS = ["terminal", "json", "brief", "sarif", "github", "markdown"] as const;
export type OutputFormat = (typeof OUTPUT_FORMATS)[number];

export type CardLayout = "large" | "summary" | "inline" | "none";

export type PlatformField = {
  value: string | null;
  source: string | null;
  truncated: boolean;
  charLimit: number | null;
};

export type PlatformImage = {
  url: string | null;
  source: "og:image" | "twitter:image" | null;
  meetsMinimum: boolean;
  rendersAsLarge: boolean;
};

export type PlatformPreview = {
  platform: Platform;
  label: string;
  cardLayout: CardLayout;
  title: PlatformField;
  description: PlatformField;
  image: PlatformImage;
  url: string | null;
  siteName: string | null;
  warnings: Warning[];
};

export type PageReport = {
  path: string;
  source: string;
  score: number;
  /** Share of the 100 points that could be checked (lower when images were skipped). */
  coverage: number;
  status: PageStatus;
  meta: SocialMeta;
  /** Primary image probe (first og:image, else first twitter:image). */
  image: ImageAudit | null;
  /** Every distinct social image validated on the page. */
  images?: ImageAudit[];
  checks: CheckResult[];
  warnings: Warning[];
  platforms: PlatformPreview[];
  /** Search and AI signals; absent when discovery checks are off. */
  signals?: PageSignalSummary;
  /**
   * Set on folder and sitemap audits for pages left out of the summary. "noindex":
   * meta robots says noindex or none, so missing card tags are not issues there
   * (tags that are present are still checked).
   */
  notScored?: "noindex";
};

/** Search and AI signals read from one page. */
export type PageSignalSummary = {
  lang: string | null;
  /** Directives from meta robots/googlebot/bingbot, e.g. ["noindex"]. */
  robots: string[];
  /** schema.org types found in valid JSON-LD blocks, e.g. ["Organization", "WebSite"]. */
  structuredData: string[];
};

export type BlockedCrawler = {
  token: string;
  owner: string;
  purpose: "search" | "training";
  role: string;
};

/** Whether search engines and AI tools can find and read the site. Never affects the card score. */
export type Discoverability = {
  /** The build folder or origin that robots.txt, llms.txt and the sitemap were read from. */
  source: string;
  robotsTxt: {
    found: boolean;
    /** Set when the server failed to answer for robots.txt, so `found: false` does not mean there is none. */
    unreadable?: true;
    blocked: BlockedCrawler[];
    sitemaps: string[];
  };
  llmsTxt: { found: boolean };
  sitemap: { found: boolean; location: string | null };
  warnings: Warning[];
};

export type TargetType = "url" | "urls" | "folder" | "file" | "stdin" | "sitemap";

export type FrameworkId =
  | "nextjs-app"
  | "nextjs-pages"
  | "astro"
  | "vite"
  | "nuxt"
  | "sveltekit"
  | "remix"
  | "hugo"
  | "eleventy";

export type FrameworkInfo = {
  id: FrameworkId;
  name: string;
  rootDir: string;
  /** Key metadata/head files found in the repository. */
  metadataFiles: string[];
  /** Directory where static assets like robots.txt, sitemap.xml and og.png live. */
  publicDir: string | null;
  /** Short guidance for setting social tags in this framework. */
  hint: string;
};

/** "partial": some crawlers, some pages, or no quoting. "unknown": robots.txt could not be read. */
export type SearchAccessStatus = "open" | "partial" | "blocked" | "unknown";

export type SearchAccess = {
  status: SearchAccessStatus;
  /** The reason, as a sentence. */
  message: string;
};

/** The level above 100 points. See GOLD_CODES for what it takes. */
export type Gold = {
  earned: boolean;
  /** Warning codes still to fix. Empty when earned. */
  missing: string[];
};

export type AuditReport = {
  tool: "shipcard";
  version: string;
  createdAt: string;
  target: {
    type: TargetType;
    /** What was audited. For "urls", every address, separated by spaces. */
    input: string;
  };
  summary: {
    score: number;
    minScore: number;
    /** Mean share of the 100 points that could be checked across pages. */
    coverage: number;
    pagesScanned: number;
    passed: number;
    warnings: number;
    failed: number;
    skipped?: number;
    /** Pages audited but left out of the score and counts (see PageReport.notScored). */
    notScored?: number;
    /** Sitemap audits: unique page URLs the sitemap lists. A minimum when sitemapUrlsPartial is set. */
    sitemapUrls?: number;
    /** Sitemap audits: true when some child sitemaps of an index were not read (--max-pages reached or unreachable). */
    sitemapUrlsPartial?: boolean;
    /** Whether search engines and AI tools may read the pages. Separate from the score; absent when it was not checked. */
    searchAccess?: SearchAccess;
    /** Set when every page scored 100 and everything could be checked. Separate from the score. */
    gold?: Gold;
    /** One sentence on how the links share and who can read them. Set by audit(). */
    verdict?: string;
  };
  pages: PageReport[];
  siteWarnings?: SiteWarning[];
  skipped?: SkippedPage[];
  /** robots.txt, sitemap and llms.txt checks; absent for file/stdin targets or with discovery off. */
  discoverability?: Discoverability;
  /** Detected web framework and repository source hints for folder audits. */
  framework?: FrameworkInfo;
};

export type PlatformConfig = {
  /** Platforms to omit from platform previews and platform-level warnings. */
  skip?: Platform[];
  /** Platforms explicitly prioritized (e.g. ["pinterest"] upgrades pinterest-image-not-vertical to warning). */
  require?: Platform[];
};

export type ConfigOverride = {
  /** Glob patterns matching logical page paths (e.g. ["/legal/**"]). */
  files: string[];
  /** Warning codes to suppress on matching pages (e.g. ["jsonld-missing"]). */
  suppress?: WarningCode[];
};

export type AuditOptions = {
  baseUrl?: string;
  baseDir?: string;
  /** Intended production origin (e.g. https://acme.dev), used for host inference and localhost dev-server audits. */
  siteUrl?: string;
  validateImages?: boolean;
  offline?: boolean;
  timeoutMs?: number;
  version?: string;
  /** Glob patterns of logical paths or basenames to skip (e.g. "404.html", "/admin/**"). */
  ignore?: string[];
  /** Include <meta http-equiv="refresh"> redirect stub pages in multi-page audits. Default false. */
  includeRedirects?: boolean;
  /** Treat a URL target as an XML sitemap even if the URL does not end in .xml. */
  sitemap?: boolean;
  /** Maximum pages to audit from a sitemap (default 50) or folder (unlimited by default). */
  maxPages?: number;
  /** Number of pages audited in parallel (default: 8 for folders, 5 for sitemaps). */
  concurrency?: number;
  /** Check robots.txt, sitemap, llms.txt, meta robots and JSON-LD. Default true. */
  discovery?: boolean;
  /** Custom fetch implementation for URL, sitemap, image and discovery fetches. */
  fetchImpl?: typeof fetch;
  /** Bot preset (e.g. "linkedin", "x", "openai") or custom User-Agent string for live fetches. */
  as?: string;
  /** Platform filtering / priority rules (usually from shipcard.config.json). */
  platforms?: PlatformConfig;
  /** Per-path warning suppression overrides (usually from shipcard.config.json). */
  overrides?: ConfigOverride[];
};
