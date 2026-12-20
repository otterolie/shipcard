import { Parser } from "htmlparser2";
import { auditHtml } from "./html.js";
import { failedPage } from "./folder.js";
import { extractMetaWithStats } from "../meta/extract.js";
import { parseXRobotsTag } from "../discovery/index.js";
import { buildReport } from "./report.js";
import { createImageCache } from "../image/validate.js";
import { DEFAULT_FETCH_TIMEOUT_MS } from "../limits.js";
import { formatBotHttpError, resolveUserAgent, type ResolvedBot } from "../util/bots.js";
import { mapWithConcurrency } from "../util/concurrency.js";
import { isIgnoredPath } from "../util/glob.js";
import { isHttpUrl } from "../util/url.js";
import { describeFetchError, errorMessage, isHtmlResponse, mediaType, NotHtmlError, readTextBounded } from "../util/http.js";
import { VERSION } from "../version.js";
import type { AuditOptions, AuditReport, PageReport, SkippedPage } from "../types.js";

const DEFAULT_MAX_PAGES = 50;
const SITEMAP_CONCURRENCY = 5;
const MAX_CHILD_SITEMAPS = 25;

export type AuditSitemapOptions = AuditOptions;

/** Parse <loc> entries from an XML <urlset> or <sitemapindex> document. */
export function parseSitemapXml(xml: string): { urls: string[]; sitemaps: string[] } {
  const urls: string[] = [];
  const sitemaps: string[] = [];

  const stack: string[] = [];
  let inLoc: "url" | "sitemap" | null = null;
  let buf: string[] = [];

  const normalizeSitemapTag = (raw: string): string => {
    const lower = raw.toLowerCase();
    const colon = lower.indexOf(":");
    if (colon === -1) return lower;
    const prefix = lower.slice(0, colon);
    // Ignore non-sitemap namespace extensions like <image:loc> and <video:loc>.
    return prefix === "sitemap" || prefix === "sm" ? lower.slice(colon + 1) : lower;
  };

  const parser = new Parser(
    {
      onopentag(name) {
        const tag = normalizeSitemapTag(name);
        const parent = stack[stack.length - 1];
        if (tag === "loc" && (parent === "url" || parent === "sitemap")) {
          inLoc = parent;
          buf = [];
        }
        stack.push(tag);
      },
      ontext(text) {
        if (inLoc) buf.push(text);
      },
      onclosetag(name) {
        const tag = normalizeSitemapTag(name);
        if (tag === "loc" && inLoc) {
          const loc = buf.join("").trim();
          if (loc && isHttpUrl(loc)) {
            if (inLoc === "sitemap") sitemaps.push(loc);
            else urls.push(loc);
          }
          inLoc = null;
        }
        if (stack.length > 0) stack.pop();
      },
    },
    { xmlMode: true, decodeEntities: true },
  );

  parser.write(xml);
  parser.end();

  return { urls, sitemaps };
}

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

  const imageCache = createImageCache();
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
      const page = await auditHtml(html, {
        extraction,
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

  return buildReport(pages, {
    version,
    type: "sitemap",
    input: sitemapUrl,
    skipped,
    sitemapUrls: { count: listed.size, partial },
  });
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
