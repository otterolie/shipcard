import type { PageReport } from "../types.js";
import { isHttpUrl, isLocalhostUrl, isPlaceholderUrl } from "../util/url.js";

export type RefreshLink = { label: string; url: string };

/** The page's public URL: where it was fetched, else its canonical or og:url. Null when it has none. */
export function publicPageUrl(page: PageReport): string | null {
  for (const candidate of [page.source, page.meta.canonical, page.meta.url]) {
    if (candidate && isHttpUrl(candidate) && !isLocalhostUrl(candidate) && !isPlaceholderUrl(candidate)) {
      return candidate;
    }
  }
  return null;
}

/** Platform tools that re-fetch a URL, replacing the card they cached before a fix. */
export function refreshLinks(pageUrl: string): RefreshLink[] {
  const encoded = encodeURIComponent(pageUrl);
  return [
    { label: "Facebook", url: `https://developers.facebook.com/tools/debug/?q=${encoded}` },
    { label: "LinkedIn", url: `https://www.linkedin.com/post-inspector/inspect/${encoded}` },
  ];
}
