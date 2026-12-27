import { Parser } from "htmlparser2";
import { isHttpUrl } from "../util/url.js";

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
