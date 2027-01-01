import { auditHtml } from "./html.js";
import { failedPage } from "./folder.js";
import { hasCardTags, retryAsLinkChecker } from "./link-checker.js";
import { extractMetaWithStats } from "../meta/extract.js";
import { parseXRobotsTag } from "../discovery/index.js";
import { parseSitemapXml } from "../discovery/sitemap-xml.js";
import { buildReport } from "./report.js";
import { createImageCache } from "../image/validate.js";
import { DEFAULT_FETCH_TIMEOUT_MS } from "../limits.js";
import { formatBotHttpError, resolveUserAgent, type ResolvedBot } from "../util/bots.js";
import { mapWithConcurrency } from "../util/concurrency.js";
import { isIgnoredPath } from "../util/glob.js";
import { describeFetchError, errorMessage, isHtmlResponse, mediaType, NotHtmlError, readTextBounded } from "../util/http.js";
import { VERSION } from "../version.js";
import type { AuditOptions, AuditReport, PageReport, SkippedPage } from "../types.js";

const DEFAULT_MAX_PAGES = 50;
const SITEMAP_CONCURRENCY = 5;
const MAX_CHILD_SITEMAPS = 25;

export type AuditSitemapOptions = AuditOptions;

/** Fetch an XML sitemap (or sitemap index) and audit each listed page URL. */
export async function auditSitemap(
  sitemapUrl: string,
  options: AuditSitemapOptions = {},
): Promise<AuditReport> {
  const version = options.version ?? VERSION;
  const maxPages = options.maxPages ?? DEFAULT_MAX_PAGES;
  const fetchImpl = options.fetchImpl ?? fetch;
  const { userAgent, bot } = resolveUserAgent(options.as, version);

  const timeoutMs = options.timeoutMs ?? DEFAULT_FETCH_TIMEOUT_MS;
  const xml = await fetchText(sitemapUrl, {
    fetchImpl,
    timeoutMs,
    userAgent,
    bot,
    accept: "application/xml, text/xml, */*",
  });

  const parsed = parseSitemapXml(xml);

  // Every unique URL the sitemap lists is counted, so a report can say when
  // --max-pages cut the audit short ("200 of 1,099 sitemap URLs").
  const listed = new Set<string>();
  const targets: string[] = [];
  const skipped: SkippedPage[] = [];
  let eligible = 0;
  const consider = (url: string) => {
    if (listed.has(url)) return;
    listed.add(url);
    const pathname = safePathname(url);
    if (pathname && isIgnoredPath(pathname, options.ignore)) {
      skipped.push({ path: url, reason: "ignored" });
      return;
    }
    eligible++;
    if (targets.length < maxPages) targets.push(url);
  };
  parsed.urls.forEach(consider);

  // Follow child sitemaps one level deep if this is a sitemap index. Reading
  // stops once there are more pages than --max-pages, so the count is a minimum.
  let partial = false;
  if (parsed.urls.length === 0 && parsed.sitemaps.length > 0) {
    const seenChildren = new Set<string>();
    let fetchedChildren = 0;
    for (const childUrl of parsed.sitemaps) {
      if (seenChildren.has(childUrl)) continue;
      seenChildren.add(childUrl);
      if (eligible > maxPages || fetchedChildren >= MAX_CHILD_SITEMAPS) {
        partial = true;
        break;
      }
      fetchedChildren++;
      try {
        const childXml = await fetchText(childUrl, {
          fetchImpl,
          timeoutMs,
          userAgent,
          bot,
          accept: "application/xml, text/xml, */*",
        });
        parseSitemapXml(childXml).urls.forEach(consider);
      } catch {
        // skip unreachable child sitemap; its URLs are not counted
        partial = true;
      }
    }
  }

  if (targets.length === 0 && skipped.length === 0) {
    throw new Error(`No URLs found in sitemap: ${sitemapUrl}`);
  }

  const audited = await auditPages(targets, options);
  return buildReport(audited.pages, {
    version,
    type: "sitemap",
    input: sitemapUrl,
    skipped: [...skipped, ...audited.skipped],
    sitemapUrls: { count: listed.size, partial },
  });
}

/** Fetch and audit several pages of one site into one report. */
export async function auditUrls(urls: string[], options: AuditOptions = {}): Promise<AuditReport> {
  const targets = [...new Set(urls.map((url) => new URL(url).href))];
  // robots.txt, the sitemap and llms.txt are read once, so one report can only cover one site.
  const origins = new Set(targets.map((url) => new URL(url).origin));
  if (origins.size > 1) {
    throw new Error(`Pass pages of one site at a time; these are on ${[...origins].join(" and ")}.`);
  }
  const { pages, skipped } = await auditPages(targets, options);
  return buildReport(pages, { version: options.version ?? VERSION, type: "urls", input: targets.join(" "), skipped });
}

async function auditPages(
  targets: string[],
  options: AuditOptions,
): Promise<{ pages: PageReport[]; skipped: SkippedPage[] }> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_FETCH_TIMEOUT_MS;
  const { userAgent, bot } = resolveUserAgent(options.as, options.version ?? VERSION);
  const imageCache = createImageCache();
  // Once one page without card tags has none for link checkers either, stop asking twice.
  let retryPages = !bot;
  const concurrency = Math.max(1, options.concurrency ?? SITEMAP_CONCURRENCY);
  const outcomes = await mapWithConcurrency<
    string,
    { page: PageReport } | { skipped: SkippedPage }
  >(targets, concurrency, async (url) => {
    try {
      const fetched = await fetchHtml(url, {
        fetchImpl,
        timeoutMs,
        userAgent,
        bot,
      });
      if ("notHtml" in fetched) {
        return { skipped: { path: url, reason: "not-html" as const } };
      }
      const { html, finalUrl, responseRobots } = fetched;
      const extraction = extractMetaWithStats(html);
      if (!options.includeRedirects && extraction.isRedirect) {
        return { skipped: { path: finalUrl, reason: "redirect" as const } };
      }
      const retry = retryPages && !hasCardTags(extraction)
        ? await retryAsLinkChecker(finalUrl, extraction, { fetchImpl, timeoutMs })
        : null;
      if (!retry && !hasCardTags(extraction)) retryPages = false;
      const page = await auditHtml(html, {
        extraction: retry?.extraction ?? extraction,
        extraWarnings: retry ? [retry.warning] : [],
        source: finalUrl,
        path: finalUrl,
        sourceUrl: finalUrl,
        baseUrl: finalUrl,
        siteUrl: options.siteUrl,
        validateImages: options.validateImages,
        discovery: options.discovery,
        timeoutMs: options.timeoutMs,
        offline: options.offline,
        as: options.as,
        responseRobots,
        imageCache,
        fetchImpl,
      });
      return { page };
    } catch (err) {
      return { page: failedPage(url, url, errorMessage(err)) };
    }
  });

  const pages: PageReport[] = [];
  const skipped: SkippedPage[] = [];
  const seenFinalUrls = new Set<string>();
  for (const outcome of outcomes) {
    if ("skipped" in outcome) {
      skipped.push(outcome.skipped);
    } else {
      if (seenFinalUrls.has(outcome.page.path)) continue;
      seenFinalUrls.add(outcome.page.path);
      pages.push(outcome.page);
    }
  }

  return { pages, skipped };
}

async function fetchText(
  url: string,
  opts: { fetchImpl: typeof fetch; timeoutMs: number; userAgent: string; bot: ResolvedBot | null; accept: string },
): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs);
  try {
    let response: Response;
    try {
      response = await opts.fetchImpl(url, {
        redirect: "follow",
        signal: controller.signal,
        headers: { "user-agent": opts.userAgent, accept: opts.accept },
      });
    } catch (err) {
      throw new Error(`Could not fetch ${url}: ${describeFetchError(err, opts)}`, { cause: err });
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      throw new Error(formatBotHttpError(response.status, url, opts.bot));
    }
    return await readTextBounded(response, controller);
  } finally {
    clearTimeout(timer);
  }
}

async function fetchHtml(
  url: string,
  opts: { fetchImpl: typeof fetch; timeoutMs: number; userAgent: string; bot: ResolvedBot | null },
): Promise<{ html: string; finalUrl: string; responseRobots: string[] } | { notHtml: NotHtmlError }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs);
  try {
    let response: Response;
    try {
      response = await opts.fetchImpl(url, {
        redirect: "follow",
        signal: controller.signal,
        headers: { "user-agent": opts.userAgent, accept: "text/html" },
      });
    } catch (err) {
      throw new Error(describeFetchError(err, opts), { cause: err });
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      throw new Error(
        opts.bot ? formatBotHttpError(response.status, url, opts.bot) : `HTTP ${response.status}`,
      );
    }
    if (!isHtmlResponse(response)) {
      controller.abort();
      await response.body?.cancel().catch(() => {});
      return { notHtml: new NotHtmlError(response.url || url, mediaType(response)!) };
    }
    const responseRobots = parseXRobotsTag(response.headers.get("x-robots-tag"), opts.bot?.token);
    return {
      html: await readTextBounded(response, controller),
      finalUrl: response.url || url,
      responseRobots,
    };
  } finally {
    clearTimeout(timer);
  }
}

function safePathname(url: string): string | null {
  try {
    return new URL(url).pathname;
  } catch {
    return null;
  }
}
