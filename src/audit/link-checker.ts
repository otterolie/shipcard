import { issue } from "../codes.js";
import { extractMetaWithStats, type MetaExtraction } from "../meta/extract.js";
import { resolveBotUserAgent } from "../util/bots.js";
import { isHtmlResponse, readTextBounded } from "../util/http.js";
import type { Warning } from "../types.js";

/** Whether the document has any Open Graph or Twitter tag. */
export function hasCardTags({ meta }: MetaExtraction): boolean {
  return Object.keys(meta.raw.openGraph).length > 0 || Object.keys(meta.raw.twitter).length > 0;
}

/**
 * Some sites (TikTok is one) send card tags only to link checkers they know.
 * Ask again as WhatsApp and return its card tags, or null if it gets none.
 * Search signals stay those of the ordinary page. Never throws: a refusal here
 * says nothing about the page that was already read.
 */
export async function retryAsLinkChecker(
  url: string,
  ordinary: MetaExtraction,
  opts: { fetchImpl: typeof fetch; timeoutMs: number },
): Promise<{ extraction: MetaExtraction; warning: Warning } | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs);
  try {
    const response = await opts.fetchImpl(url, {
      redirect: "follow",
      signal: controller.signal,
      headers: { "user-agent": resolveBotUserAgent("whatsapp").userAgent, accept: "text/html" },
    });
    if (!response.ok || !isHtmlResponse(response)) {
      await response.body?.cancel().catch(() => {});
      return null;
    }
    const seen = extractMetaWithStats(await readTextBounded(response, controller));
    if (!hasCardTags(seen)) return null;
    return {
      extraction: { ...seen, signals: ordinary.signals, isRedirect: ordinary.isRedirect },
      warning: issue(
        "tags-only-for-some-apps",
        "An ordinary request gets no card tags, but one sent as WhatsApp does. This report uses the tags WhatsApp gets.",
      ),
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
