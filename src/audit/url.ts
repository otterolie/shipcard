import { auditHtml } from "./html.js";
import { hasCardTags, retryAsLinkChecker } from "./link-checker.js";
import { buildReport } from "./report.js";
import { extractMetaWithStats } from "../meta/extract.js";
import { parseXRobotsTag } from "../discovery/index.js";
import { DEFAULT_FETCH_TIMEOUT_MS } from "../limits.js";
import { formatBotHttpError, resolveUserAgent } from "../util/bots.js";
import { describeFetchError, isHtmlResponse, mediaType, NotHtmlError, readTextBounded } from "../util/http.js";
import { VERSION } from "../version.js";
import type { AuditOptions, AuditReport } from "../types.js";

/** Fetch a URL and audit the HTML response. */
export async function auditUrl(url: string, options: AuditOptions = {}): Promise<AuditReport> {
  const version = options.version ?? VERSION;
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_FETCH_TIMEOUT_MS;
  const { userAgent, bot } = resolveUserAgent(options.as, version);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let html: string;
  let finalUrl = url;
  let responseRobots: string[] = [];
  try {
    let response: Response;
    try {
      response = await fetchImpl(url, {
        redirect: "follow",
        signal: controller.signal,
        headers: { "user-agent": userAgent, accept: "text/html" },
      });
    } catch (err) {
      throw new Error(`Could not fetch ${url}: ${describeFetchError(err, { timeoutMs })}`, { cause: err });
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      throw new Error(formatBotHttpError(response.status, url, bot));
    }
    finalUrl = response.url || url;
    if (!isHtmlResponse(response)) {
      controller.abort();
      await response.body?.cancel().catch(() => {});
      const notHtml = new NotHtmlError(finalUrl, mediaType(response)!);
      notHtml.message += ". shipcard audits HTML pages; pass a page URL or a sitemap.";
      throw notHtml;
    }
    responseRobots = parseXRobotsTag(response.headers.get("x-robots-tag"), bot?.token);
    html = await readTextBounded(response, controller);
  } finally {
    clearTimeout(timer);
  }

  const extraction = extractMetaWithStats(html);
  const retry = bot || hasCardTags(extraction) ? null : await retryAsLinkChecker(finalUrl, extraction, { fetchImpl, timeoutMs });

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
    fetchImpl,
  });

  return buildReport([page], { version, type: "url", input: url });
}
