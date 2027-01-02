import fsp from "node:fs/promises";
import path from "node:path";
import { issue } from "../codes.js";
import { DEFAULT_PROBE_TIMEOUT_MS } from "../limits.js";
import type { PageSignals } from "../meta/extract.js";
import type {
  AuditReport,
  BlockedCrawler,
  ConfigOverride,
  Discoverability,
  PageSignalSummary,
  Warning,
} from "../types.js";
import { searchAccess, type RobotsState } from "../audit/verdict.js";
import { suppressedCodes } from "../util/overrides.js";
import { readTextBounded, USER_AGENT } from "../util/http.js";
import { isHttpUrl, isLocalhostUrl } from "../util/url.js";
import { checkFolderConsistency, sitemapEntryWarnings } from "./consistency.js";
import { CRAWLERS } from "./crawlers.js";
import { missingJsonLdFields } from "./jsonld.js";
import { isAllowed, parseRobotsTxt, type RobotsTxt } from "./robots.js";

/** RFC 9309 §2.5 maximum robots.txt size (500 KiB, rounded to 512 KiB for site files). */
const MAX_SITE_FILE_BYTES = 512 * 1024;

// Checks that decide whether search engines and AI tools can find, read and
// cite a site. They never change the social card score.

/** Reads a site file such as "/robots.txt"; resolves null when it does not exist. */
export type SiteFileReader = (sitePath: string) => Promise<string | null>;

/** Page-level warnings from meta robots, HTTP X-Robots-Tag, JSON-LD and <html lang>. */
export function checkPageSignals(
  signals: PageSignals,
  options: { responseRobots?: string[]; /** Also check markup only home pages need. */ home?: boolean } = {},
): {
  summary: PageSignalSummary;
  warnings: Warning[];
} {
  const warnings: Warning[] = [];
  const metaDirectives = new Set(signals.robots);
  const headerDirectives = new Set(options.responseRobots ?? []);
  const combinedRobots = [...new Set([...signals.robots, ...(options.responseRobots ?? [])])];

  if (metaDirectives.has("noindex") || metaDirectives.has("none")) {
    warnings.push(issue("meta-robots-noindex", "meta robots says noindex, so this page stays out of search and AI answers."));
  }
  if (metaDirectives.has("nosnippet")) {
    warnings.push(issue("meta-robots-nosnippet", "meta robots says nosnippet, so search and AI answers can't quote this page."));
  }
  if (headerDirectives.has("noindex") || headerDirectives.has("none")) {
    warnings.push(
      issue("x-robots-tag-noindex", "HTTP X-Robots-Tag header says noindex, so this page stays out of search and AI answers."),
    );
  }
  if (headerDirectives.has("nosnippet")) {
    warnings.push(
      issue("x-robots-tag-nosnippet", "HTTP X-Robots-Tag header says nosnippet, so search and AI answers can't quote this page."),
    );
  }
  if (
    metaDirectives.has("noai") ||
    metaDirectives.has("noimageai") ||
    headerDirectives.has("noai") ||
    headerDirectives.has("noimageai")
  ) {
    warnings.push(issue("meta-robots-noai", "robots directives ask AI tools not to use this page (noai/noimageai)."));
  }

  const structuredData: string[] = [];
  const parsedBlocks: unknown[] = [];
  let invalidBlocks = 0;
  for (const block of signals.jsonLd) {
    try {
      const parsed: unknown = JSON.parse(block);
      parsedBlocks.push(parsed);
      collectTypes(parsed, structuredData);
    } catch {
      invalidBlocks++;
    }
  }
  if (invalidBlocks > 0) {
    warnings.push(
      issue("jsonld-invalid", `${invalidBlocks} JSON-LD block${invalidBlocks > 1 ? "s are" : " is"} not valid JSON.`),
    );
  } else if (signals.jsonLd.length === 0) {
    warnings.push(issue("jsonld-missing", "The page has no JSON-LD structured data."));
  }

  const missingFields = missingJsonLdFields(parsedBlocks, { home: options.home });
  if (missingFields.length > 0) {
    warnings.push(issue("jsonld-missing-fields", `JSON-LD ${missingFields.join(" ")}`));
  }

  if (!signals.lang) warnings.push(issue("html-lang-missing", "<html> has no lang attribute."));

  return {
    summary: { lang: signals.lang, robots: combinedRobots, structuredData: [...new Set(structuredData)] },
    warnings,
  };
}

const PARAMETERIZED_ROBOTS_DIRECTIVES = new Set([
  "max-snippet",
  "max-image-preview",
  "max-video-preview",
  "unavailable_after",
]);

const SEARCH_CRAWLER_TOKENS = new Set(
  CRAWLERS.filter((c) => c.purpose === "search").map((c) => c.token.toLowerCase()),
);

/**
 * Parse an HTTP `X-Robots-Tag` header into lowercased directive tokens that apply
 * globally or to search/AI search crawlers (plus an optional specific bot token).
 */
export function parseXRobotsTag(headerValue: string | null | undefined, botToken?: string): string[] {
  if (!headerValue) return [];
  const out = new Set<string>();
  const targetBot = botToken?.trim().toLowerCase();
  let activeBot: string | null = null;

  // Preserve HTTP-date commas inside `unavailable_after: Thu, 25 Jun 2026 ...`
  const sanitized = headerValue.replace(
    /(unavailable_after\s*:\s*(?:mon|tue|wed|thu|fri|sat|sun)),/gi,
    "$1 ",
  );

  for (const rawPart of sanitized.split(",")) {
    let part = rawPart.trim();
    if (!part) continue;

    const colonIdx = part.indexOf(":");
    if (colonIdx > 0) {
      const prefix = part.slice(0, colonIdx).trim().toLowerCase();
      if (
        /^[a-z0-9_.*-]+$/.test(prefix) &&
        !/^\d+$/.test(prefix) &&
        !PARAMETERIZED_ROBOTS_DIRECTIVES.has(prefix)
      ) {
        activeBot = prefix;
        part = part.slice(colonIdx + 1).trim();
        if (!part) continue;
      }
    }

    const applies =
      activeBot === null ||
      activeBot === "*" ||
      SEARCH_CRAWLER_TOKENS.has(activeBot) ||
      (targetBot !== undefined && activeBot === targetBot);
    if (!applies) continue;

    const directive = part.split(/[:\s]/)[0]?.trim().toLowerCase();
    if (directive && !/^\d+$/.test(directive)) out.add(directive);
  }

  return [...out];
}

/** Site-level checks: robots.txt rules for search and AI crawlers, the sitemap and llms.txt. */
export async function checkSite(read: SiteFileReader, source: string): Promise<Discoverability> {
  const warnings: Warning[] = [];
  const [robotsText, llmsText] = await Promise.all([read("/robots.txt"), read("/llms.txt")]);

  const robots = robotsText === null ? null : parseRobotsTxt(robotsText);
  const blocked: BlockedCrawler[] = robots
    ? CRAWLERS.filter((c) => !isAllowed(robots, c.token, "/")).map(({ token, owner, purpose, role }) => ({
        token,
        owner,
        purpose,
        role,
      }))
    : [];

  if (!robots) {
    warnings.push(issue("robots-txt-missing", "No robots.txt was found."));
  } else if (blocksEntireSite(robots)) {
    warnings.push(issue("robots-blocks-all", "robots.txt blocks every crawler from the whole site (User-agent: * / Disallow: /)."));
  } else {
    const search = blocked.filter((c) => c.purpose === "search");
    const training = blocked.filter((c) => c.purpose === "training");
    if (search.length > 0) {
      warnings.push(
        issue("robots-blocks-ai-search", `robots.txt blocks ${describe(search)}, so the site can't appear in ${search.map((c) => c.role).join(", ")}.`),
      );
    }
    if (training.length > 0) {
      warnings.push(issue("robots-blocks-ai-training", `robots.txt blocks ${describe(training)}.`));
    }
    if (robots.sitemaps.length === 0) {
      warnings.push(issue("robots-sitemap-missing", "robots.txt has no Sitemap: line."));
    }
  }

  let sitemapLocation: string | null = robots?.sitemaps[0] ?? null;
  if (!sitemapLocation) {
    for (const candidate of ["/sitemap.xml", "/sitemap_index.xml", "/sitemap-index.xml"]) {
      if ((await read(candidate)) !== null) {
        sitemapLocation = candidate;
        break;
      }
    }
  }
  if (!sitemapLocation) warnings.push(issue("sitemap-missing", "No sitemap was found (robots.txt Sitemap: line or /sitemap.xml)."));

  if (llmsText === null) {
    warnings.push(issue("llms-txt-missing", "No /llms.txt was found."));
  } else {
    const problems = llmsTxtProblems(llmsText);
    if (problems.length > 0) warnings.push(issue("llms-txt-invalid", `llms.txt ${problems.join(", ")}.`));
  }

  return {
    source,
    robotsTxt: { found: robots !== null, blocked, sitemaps: robots?.sitemaps ?? [] },
    llmsTxt: { found: llmsText !== null },
    sitemap: { found: sitemapLocation !== null, location: sitemapLocation },
    warnings,
  };
}

/** Problems with an llms.txt file: no H1 (all llmstxt.org requires), or no Markdown links to follow. */
export function llmsTxtProblems(text: string): string[] {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const problems: string[] = [];
  if (!lines[0]?.startsWith("# ")) problems.push("does not start with a # title");
  if (!/\[[^\[\]\r\n]+\]\([^\s)\r\n]+\)/.test(text)) problems.push("has no [name](url) links");
  return problems;
}

/**
 * Read site files from the first build folder that has them. Next.js stores what app/robots.ts,
 * app/sitemap.ts and other prerendered routes return as "robots.txt.body" and so on.
 */
export function folderReader(roots: string[]): SiteFileReader {
  return async (sitePath) => {
    for (const root of roots) {
      const file = path.join(root, sitePath);
      for (const candidate of [file, `${file}.body`]) {
        const text = await fsp.readFile(candidate, "utf8").catch(() => null);
        if (text !== null && !looksLikeHtml(text)) return text;
      }
    }
    return null;
  };
}

/** Fetch site files from a live origin such as https://example.com. Rejects when the server gives no usable answer. */
function originReader(
  origin: string,
  timeoutMs = DEFAULT_PROBE_TIMEOUT_MS,
  fetchImpl: typeof fetch = fetch,
  userAgent = USER_AGENT,
): SiteFileReader {
  return async (sitePath) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetchImpl(new URL(sitePath, origin), {
        redirect: "follow",
        signal: controller.signal,
        headers: { "user-agent": userAgent },
      });
      if (!res.ok) {
        await res.body?.cancel().catch(() => {});
        // RFC 9309: a 4xx means there is no file. A server error or rate limit says nothing either way.
        if (res.status >= 500 || res.status === 429) throw new Error(`HTTP ${res.status}`);
        return null;
      }
      const text = await readTextBounded(res, controller, MAX_SITE_FILE_BYTES);
      return looksLikeHtml(text) ? null : text;
    } finally {
      clearTimeout(timer);
    }
  };
}

// Single-page apps often answer every path, /robots.txt included, with their
// index.html and a 200. That is not a robots.txt.
function looksLikeHtml(text: string): boolean {
  const stripped = text.replace(/^\uFEFF/, "").replace(/^(?:\s|<!--[\s\S]*?-->)+/, "");
  return /^(<!doctype html|<html\b)/i.test(stripped);
}

/** True only when robots.txt blocks both "/" and subpaths for every crawler with no Allow override. */
function blocksEntireSite(robots: RobotsTxt): boolean {
  const probes = ["/", "/__shipcard_probe__"];
  if (!probes.every((p) => !isAllowed(robots, "*", p))) return false;
  if (!CRAWLERS.every((c) => probes.every((p) => !isAllowed(robots, c.token, p)))) return false;
  const starAllowsSubpath = robots.groups
    .filter((g) => g.agents.includes("*"))
    .some((g) => g.rules.some((r) => r.allow && r.pattern.length > 0));
  return !starAllowsSubpath;
}

function describe(crawlers: BlockedCrawler[]): string {
  return crawlers.map((c) => `${c.token} (${c.owner})`).join(", ");
}

function collectTypes(node: unknown, out: string[]): void {
  if (Array.isArray(node)) {
    for (const item of node) collectTypes(item, out);
    return;
  }
  if (!node || typeof node !== "object") return;
  const record = node as Record<string, unknown>;
  const type = record["@type"];
  if (typeof type === "string") out.push(type);
  else if (Array.isArray(type)) out.push(...type.filter((t): t is string => typeof t === "string"));
  if (record["@graph"]) collectTypes(record["@graph"], out);
}

/** Convert a PageReport path (URL or logical folder path) into a robots.txt pathname. */
export function pageUrlPath(pagePath: string): string {
  if (isHttpUrl(pagePath)) {
    try {
      const u = new URL(pagePath);
      return (u.pathname || "/") + u.search;
    } catch {
      return "/";
    }
  }
  const normalized = pagePath.startsWith("/") ? pagePath : `/${pagePath}`;
  if (normalized === "/index.html" || normalized === "/index.htm") return "/";
  if (/\/index\.html?$/i.test(normalized)) {
    return normalized.replace(/index\.html?$/i, "");
  }
  return normalized;
}

/**
 * Run the site checks for a finished report: read files from the build
 * folder(s) for folder audits, or from the origin for URL and sitemap audits.
 * Also checks each audited page path against robots.txt so disallowed subpaths
 * (like /docs/) are flagged on the affected pages.
 * Returns undefined for single files and stdin, which have no site around them.
 */
export async function discoverSite(
  report: AuditReport,
  options: {
    timeoutMs?: number;
    offline?: boolean;
    fetchImpl?: typeof fetch;
    userAgent?: string;
    siteUrl?: string;
    overrides?: ConfigOverride[];
  } = {},
): Promise<Discoverability | undefined> {
  const { type, input } = report.target;
  let reader: SiteFileReader | null = null;
  let source = "";
  let folderRoots: string[] = [];

  if (type === "url" || type === "urls" || type === "sitemap") {
    if (options.offline) {
      setSearchAccess(report, undefined, options.overrides);
      return undefined;
    }
    const redirected = report.pages[0]?.source;
    const base = redirected && isHttpUrl(redirected) ? redirected : input.split(" ")[0];
    const origin = new URL(base).origin;
    reader = originReader(origin, options.timeoutMs, options.fetchImpl, options.userAgent);
    source = origin;
  } else if (type === "folder") {
    const target = path.resolve(input);
    const pageRoots = report.pages.map(siteRootOf).filter((r): r is string => !!r);
    const extraRoots: string[] = [];
    for (const root of pageRoots) {
      const nextPublic = nextPublicDirFor(root);
      if (nextPublic) extraRoots.push(nextPublic);
    }
    const roots = [...new Set([...extraRoots, ...pageRoots, target])];
    reader = folderReader(roots);
    source = roots[0];
    folderRoots = roots;
  }

  if (!reader) {
    setSearchAccess(report, undefined, options.overrides);
    return undefined;
  }

  const cache = new Map<string, Promise<string | null>>();
  const unreadable = new Set<string>();
  const cachedReader: SiteFileReader = (sitePath) => {
    const hit = cache.get(sitePath);
    if (hit) return hit;
    const p = reader(sitePath).catch(() => {
      unreadable.add(sitePath);
      return null;
    });
    cache.set(sitePath, p);
    return p;
  };

  const discoverability = await checkSite(cachedReader, source);

  const robotsText = await cachedReader("/robots.txt");
  if (unreadable.has("/robots.txt")) {
    discoverability.robotsTxt.unreadable = true;
    discoverability.warnings = discoverability.warnings.filter((w) => w.code !== "robots-txt-missing");
    setSearchAccess(report, "unreadable", options.overrides);
  } else if (robotsText === null) {
    setSearchAccess(report, "none", options.overrides);
  } else {
    const robots = parseRobotsTxt(robotsText);
    setSearchAccess(report, robots, options.overrides);
    const blockedAllAtRoot = blocksEntireSite(robots);
    if (!blockedAllAtRoot) {
      const rootBlockedSearch = new Set(
        discoverability.robotsTxt.blocked.filter((c) => c.purpose === "search").map((c) => c.token),
      );
      const searchCrawlers = CRAWLERS.filter(
        (c) => c.purpose === "search" && !rootBlockedSearch.has(c.token),
      );
      if (searchCrawlers.length > 0) {
        for (const page of report.pages) {
          if (page.notScored === "noindex") continue;
          const pathname = pageUrlPath(page.path);
          if (pathname === "/") continue;
          const blockedHere = searchCrawlers.filter((c) => !isAllowed(robots, c.token, pathname));
          if (blockedHere.length === 0) continue;
          const message =
            !isAllowed(robots, "*", pathname) && blockedHere.length === searchCrawlers.length
              ? `robots.txt blocks all search and AI crawlers from ${pathname}.`
              : `robots.txt blocks ${describe(blockedHere)} from ${pathname}.`;
          page.warnings.push(issue("robots-blocks-page", message));
        }
      }
    }
  }

  if (type === "folder") {
    const { robotsTxt, sitemap } = discoverability;
    discoverability.warnings.push(
      ...(await checkFolderConsistency({
        report,
        roots: folderRoots,
        sitemaps: robotsTxt.sitemaps.length > 0 ? robotsTxt.sitemaps : sitemap.location ? [sitemap.location] : [],
        llmsText: await cachedReader("/llms.txt"),
        siteUrl: options.siteUrl,
        overrides: options.overrides,
      })),
    );
  } else if (type === "sitemap" && !isLocalhostUrl(input)) {
    const entries = report.pages.map((page) => ({ url: page.path, page }));
    discoverability.warnings.push(...sitemapEntryWarnings(entries, options.overrides));
  }

  return discoverability;
}

/** Record the access verdict, leaving out pages whose robots.txt block the config accepts. */
function setSearchAccess(report: AuditReport, robots: RobotsState | undefined, overrides?: ConfigOverride[]): void {
  const accepted = (page: AuditReport["pages"][number]) =>
    !!overrides?.length && suppressedCodes([page.path, pageUrlPath(page.path)], overrides).has("robots-blocks-page");
  const pages = report.pages.filter((p) => !accepted(p));
  const access = searchAccess({ ...report, pages }, robots, (p) => pageUrlPath(p.path));
  if (access) report.summary.searchAccess = access;
}

/** If a scanned root is Next.js `.next/server/app` or `.next/server/pages`, return sibling `public/`. */
function nextPublicDirFor(root: string): string | null {
  const marker = `${path.sep}.next${path.sep}server${path.sep}`;
  const idx = root.indexOf(marker);
  if (idx === -1) return null;
  const projectRoot = root.slice(0, idx);
  return projectRoot ? path.join(projectRoot, "public") : null;
}

/** The build root a page was found in: its file path minus its logical path. */
function siteRootOf(page: AuditReport["pages"][number]): string | null {
  const logical = page.path.split("/").join(path.sep);
  return page.source.endsWith(logical) ? page.source.slice(0, -logical.length) || path.sep : null;
}
