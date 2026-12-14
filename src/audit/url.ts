import { auditHtml } from "./html.js";
import { buildReport } from "./report.js";
import { DEFAULT_FETCH_TIMEOUT_MS } from "../limits.js";
import { describeFetchError, isHtmlResponse, mediaType, NotHtmlError, readTextBounded } from "../util/http.js";
import { VERSION } from "../version.js";
import type { AuditOptions, AuditReport } from "../types.js";

/** Fetch a URL and audit the HTML response. */
export async function auditUrl(url: string, options: AuditOptions = {}): Promise<AuditReport> {
  const version = options.version ?? VERSION;
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_FETCH_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let html: string;
  let finalUrl = url;
  try {
    let response: Response;
    try {
      response = await fetchImpl(url, {
        redirect: "follow",
        signal: controller.signal,
        headers: { "user-agent": `shipcard/${version}`, accept: "text/html" },
      });
    } catch (err) {
      throw new Error(`Could not fetch ${url}: ${describeFetchError(err, { timeoutMs })}`, { cause: err });
    }
    if (!response.ok) throw new Error(`HTTP ${response.status} when fetching ${url}`);
    finalUrl = response.url || url;
    if (!isHtmlResponse(response)) {
      controller.abort();
      const notHtml = new NotHtmlError(finalUrl, mediaType(response)!);
      notHtml.message += ". shipcard audits HTML pages; pass a page URL or a sitemap.";
      throw notHtml;
    }
    html = await readTextBounded(response, controller);
  } finally {
    clearTimeout(timer);
  }

  const page = await auditHtml(html, {
    source: finalUrl,
    path: finalUrl,
    sourceUrl: finalUrl,
    baseUrl: finalUrl,
    siteUrl: options.siteUrl,
    validateImages: options.validateImages,
    discovery: options.discovery,
    timeoutMs: options.timeoutMs,
    offline: options.offline,
    fetchImpl,
  });

  return buildReport([page], { version, type: "url", input: url });
}
