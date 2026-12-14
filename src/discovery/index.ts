import fsp from "node:fs/promises";
import path from "node:path";
import { issue } from "../codes.js";
import { DEFAULT_PROBE_TIMEOUT_MS } from "../limits.js";
import type { PageSignals } from "../meta/extract.js";
import type {
  AuditReport,
  BlockedCrawler,
  Discoverability,
  PageSignalSummary,
  Warning,
} from "../types.js";
import { readTextBounded, USER_AGENT } from "../util/http.js";
import { isHttpUrl } from "../util/url.js";
import { CRAWLERS } from "./crawlers.js";
import { isAllowed, parseRobotsTxt } from "./robots.js";

// Checks that decide whether search engines and AI tools can find, read and
// cite a site. They never change the social card score.

/** Reads a site file such as "/robots.txt"; resolves null when it does not exist. */
export type SiteFileReader = (sitePath: string) => Promise<string | null>;

/** Page-level warnings from meta robots, JSON-LD and <html lang>. */
export function checkPageSignals(signals: PageSignals): {
  summary: PageSignalSummary;
  warnings: Warning[];
} {
  const warnings: Warning[] = [];
  const directives = new Set(signals.robots);

  if (directives.has("noindex") || directives.has("none")) {
    warnings.push(issue("meta-robots-noindex", "meta robots says noindex, so this page stays out of search and AI answers."));
  }
  if (directives.has("nosnippet")) {
    warnings.push(issue("meta-robots-nosnippet", "meta robots says nosnippet, so search and AI answers can't quote this page."));
  }
  if (directives.has("noai") || directives.has("noimageai")) {
    warnings.push(issue("meta-robots-noai", "meta robots asks AI tools not to use this page (noai/noimageai)."));
  }

  const structuredData: string[] = [];
  let invalidBlocks = 0;
  for (const block of signals.jsonLd) {
    try {
      collectTypes(JSON.parse(block), structuredData);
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

  if (!signals.lang) warnings.push(issue("html-lang-missing", "<html> has no lang attribute."));

  return {
    summary: { lang: signals.lang, robots: signals.robots, structuredData: [...new Set(structuredData)] },
    warnings,
  };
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
  } else if (!isAllowed(robots, "*", "/") && blocked.length === CRAWLERS.length) {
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

/** Problems with an llms.txt file, per llmstxt.org: an H1, a > summary, and Markdown links. */
export function llmsTxtProblems(text: string): string[] {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const problems: string[] = [];
  if (!lines[0]?.startsWith("# ")) problems.push("does not start with a # title");
  if (!lines.some((l) => l.startsWith(">"))) problems.push("has no > summary line");
  if (!/\[[^\]]+\]\([^)]+\)/.test(text)) problems.push("has no [name](url) links");
  return problems;
}

/** Read site files from the first build folder that has them. */
export function folderReader(roots: string[]): SiteFileReader {
  return async (sitePath) => {
    for (const root of roots) {
      const file = path.join(root, sitePath);
      const text = await fsp.readFile(file, "utf8").catch(() => null);
      if (text !== null && !looksLikeHtml(text)) return text;
    }
    return null;
  };
}

/** Fetch site files from a live origin such as https://example.com. */
function originReader(
  origin: string,
  timeoutMs = DEFAULT_PROBE_TIMEOUT_MS,
  fetchImpl: typeof fetch = fetch,
): SiteFileReader {
  return async (sitePath) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetchImpl(new URL(sitePath, origin), {
        redirect: "follow",
        signal: controller.signal,
        headers: { "user-agent": USER_AGENT },
      });
      if (!res.ok) return null;
      const text = await readTextBounded(res, controller);
      return looksLikeHtml(text) ? null : text;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  };
}

// Single-page apps often answer every path, /robots.txt included, with their
// index.html and a 200. That is not a robots.txt.
function looksLikeHtml(text: string): boolean {
  return /^\s*(<!doctype html|<html)/i.test(text);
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

/**
 * Run the site checks for a finished report: read files from the build
 * folder(s) for folder audits, or from the origin for URL and sitemap audits.
 * Returns undefined for single files and stdin, which have no site around them.
 */
export async function discoverSite(
  report: AuditReport,
  options: { timeoutMs?: number; offline?: boolean; fetchImpl?: typeof fetch } = {},
): Promise<Discoverability | undefined> {
  const { type, input } = report.target;
  if (type === "url" || type === "sitemap") {
    if (options.offline) return undefined;
    const redirected = report.pages[0]?.source;
    const base = redirected && isHttpUrl(redirected) ? redirected : input;
    const origin = new URL(base).origin;
    return checkSite(originReader(origin, options.timeoutMs, options.fetchImpl), origin);
  }
  if (type === "folder") {
    const target = path.resolve(input);
    const roots = [
      ...new Set([...report.pages.map(siteRootOf).filter((r): r is string => !!r), target]),
    ];
    return checkSite(folderReader(roots), roots[0]);
  }
  return undefined;
}

/** The build root a page was found in: its file path minus its logical path. */
function siteRootOf(page: AuditReport["pages"][number]): string | null {
  const logical = page.path.split("/").join(path.sep);
  return page.source.endsWith(logical) ? page.source.slice(0, -logical.length) || path.sep : null;
}
