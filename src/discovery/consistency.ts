import fsp from "node:fs/promises";
import path from "node:path";
import { issue, type WarningCode } from "../codes.js";
import type { AuditReport, ConfigOverride, PageReport, Warning } from "../types.js";
import { mapWithConcurrency } from "../util/concurrency.js";
import { isInsideDir } from "../util/fs.js";
import { suppressedCodes } from "../util/overrides.js";
import { isHttpUrl, isLocalhostUrl, isPlaceholderUrl } from "../util/url.js";
import { parseSitemapXml } from "./sitemap-xml.js";

// Compares what sitemap.xml and llms.txt list with the pages that were audited.

const MAX_EXAMPLES = 5;
const STAT_CONCURRENCY = 32;
/** Pages nobody expects in a sitemap: error pages, SPA fallbacks and search-engine verification files. */
const UTILITY_PAGE = /(?:^|\/)(?:_?(?:200|404|500|offline|_error|_not-found)|google[0-9a-f]{8,})$/i;

export type ConsistencyInput = {
  report: AuditReport;
  /** Build folders that hold the site files, for folder audits. */
  roots: string[];
  /** Sitemap location from robots.txt or a default path. */
  sitemaps: string[];
  llmsText: string | null;
  siteUrl?: string;
  overrides?: ConfigOverride[];
};

/** Sitemap and llms.txt entries that disagree with a built site folder. */
export async function checkFolderConsistency(input: ConsistencyInput): Promise<Warning[]> {
  const { report, roots, overrides } = input;
  const site = siteLocation(report, input.siteUrl);
  const pages = new Map(report.pages.map((page) => [pageKey(page.path), page]));
  const pageFor = (pathname: string) =>
    pathForms(pathname, site.basePath).map((p) => pages.get(pageKey(p))).find((p) => p !== undefined);

  const listed = await readLocalSitemaps(input.sitemaps, roots, site.basePath);
  // Without a canonical or --site-url, the sitemap itself says which host the site is on.
  const host = site.host ?? hostOf(listed?.urls[0]);
  const isOwn = (url: string) => {
    if (host === null || hostOf(url) !== host) return false;
    const { pathname } = new URL(url);
    // On a subpath site the rest of the domain belongs to other builds.
    return !site.basePath || pathname === site.basePath || pathname.startsWith(`${site.basePath}/`);
  };
  const sitemapUrls = (listed?.urls ?? []).filter(isOwn);

  const warnings: Warning[] = [];
  const add = (code: WarningCode, describe: (n: number) => string, paths: string[]) => {
    const kept = [...new Set(paths)].filter((p) => !suppressedCodes([safePathname(p) ?? p], overrides).has(code));
    if (kept.length > 0) warnings.push(issue(code, `${describe(kept.length)}: ${examples(kept)}.`));
  };

  const routes = await routeCoverage(report, roots);
  const missingFiles = async (urls: string[]): Promise<string[]> => {
    const found = await mapWithConcurrency(urls, STAT_CONCURRENCY, async (url) => {
      const pathname = safePathname(url)!;
      if (routes === "assets" && !/\.[a-z0-9]+$/i.test(pathname)) return true;
      return !!pageFor(pathname) || (await existsInBuild(pathForms(pathname, site.basePath), roots));
    });
    return urls.filter((_, i) => !found[i]);
  };

  if (listed) {
    if (routes !== "none") {
      add(
        "sitemap-url-not-found",
        (n) => `The sitemap lists ${n} URL${n === 1 ? "" : "s"} with no file in the build`,
        await missingFiles(sitemapUrls),
      );
    }

    const entries = sitemapUrls.flatMap((url) => {
      const page = pageFor(safePathname(url)!);
      return page ? [{ url, page }] : [];
    });
    warnings.push(...sitemapEntryWarnings(entries, overrides));

    if (listed.complete) {
      const listedKeys = new Set(
        sitemapUrls.flatMap((url) => pathForms(safePathname(url)!, site.basePath).map(pageKey)),
      );
      const unlisted = report.pages.filter(
        (page) => belongsInSitemap(page, host) && !listedKeys.has(pageKey(page.path)),
      );
      add(
        "sitemap-pages-missing",
        (n) => `${n} indexable page${n === 1 ? " is" : "s are"} not in the sitemap`,
        unlisted.map((page) => page.path),
      );
    }
  }

  if (input.llmsText !== null && routes !== "none") {
    const links = llmsTxtLinks(input.llmsText, host).filter(isOwn);
    add(
      "llms-txt-broken-link",
      (n) => `llms.txt links to ${n} URL${n === 1 ? "" : "s"} with no file in the build`,
      await missingFiles(links),
    );
  }

  return warnings;
}

export type SitemapEntry = { url: string; page: PageReport };

/** Entries that tell crawlers to index a page the page itself says not to index. */
export function sitemapEntryWarnings(entries: SitemapEntry[], overrides?: ConfigOverride[]): Warning[] {
  const allowed = (entry: SitemapEntry, code: WarningCode) =>
    !suppressedCodes([entry.page.path, safePathname(entry.url) ?? entry.url], overrides).has(code);

  const noindex = entries.filter(
    (e) => e.page.signals?.robots.some((d) => d === "noindex" || d === "none") && allowed(e, "sitemap-url-noindex"),
  );
  const nonCanonical = entries.filter(
    (e) => !noindex.includes(e) && pointsElsewhere(e.page, e.url) && allowed(e, "sitemap-url-not-canonical"),
  );

  const warnings: Warning[] = [];
  if (noindex.length > 0) {
    const n = noindex.length;
    warnings.push(
      issue("sitemap-url-noindex", `The sitemap lists ${n} noindex page${n === 1 ? "" : "s"}: ${examples(noindex.map((e) => e.url))}.`),
    );
  }
  if (nonCanonical.length > 0) {
    const n = nonCanonical.length;
    warnings.push(
      issue(
        "sitemap-url-not-canonical",
        `The sitemap lists ${n} URL${n === 1 ? "" : "s"} whose page has a different canonical: ${examples(
          nonCanonical.map((e) => `${e.url} (canonical ${e.page.meta.canonical})`),
        )}.`,
      ),
    );
  }
  return warnings;
}

/** Absolute URLs of the Markdown links in llms.txt; relative links resolve against `host`. */
function llmsTxtLinks(text: string, host: string | null): string[] {
  const out = new Set<string>();
  for (const [, href] of text.matchAll(/\]\(([^\s()]+)(?:\s[^()\r\n]*)?\)/g)) {
    if (href.startsWith("#")) continue;
    try {
      const url = new URL(href, host ? `https://${host}/` : undefined);
      url.hash = "";
      if (isHttpUrl(url.href)) out.add(url.href);
    } catch {
      // Not a URL, e.g. a relative link on a site whose host is unknown.
    }
  }
  return [...out];
}

function belongsInSitemap(page: PageReport, host: string | null): boolean {
  if (page.notScored || page.checks.length === 0) return false;
  if (page.warnings.some((w) => w.code === "robots-blocks-page")) return false;
  const key = pageKey(page.path);
  if (UTILITY_PAGE.test(key)) return false;
  // A page that names another page as canonical is a duplicate, and stays out.
  const canonical = publicUrl(page.meta.canonical);
  if (!canonical) return true;
  if (host !== null && hostOf(canonical) !== host) return false;
  const canonicalKey = pageKey(safePathname(canonical)!);
  return canonicalKey === key || canonicalKey.endsWith(`/${key}`) || key === "";
}

/** True when the page's absolute canonical is a different URL, ignoring trailing slashes and hashes. */
function pointsElsewhere(page: PageReport, url: string): boolean {
  const canonical = publicUrl(page.meta.canonical);
  return !!canonical && comparableUrl(canonical) !== comparableUrl(url);
}

function comparableUrl(value: string): string {
  const url = new URL(value);
  return `${url.origin}${safeDecode(url.pathname).replace(/\/+$/, "")}${url.search}`;
}

/**
 * How much of the live site a build folder can prove exists. "all": every URL
 * is a file. "assets": an SPA or rewrites answer unknown routes, so only paths
 * with a file extension can be judged. "none": a server renders some pages.
 */
async function routeCoverage(report: AuditReport, roots: string[]): Promise<"all" | "assets" | "none"> {
  const { framework } = report;
  // A framework's source public/ folder holds loose files, not the built pages.
  const sourcePublicDir = framework?.publicDir ? path.resolve(framework.rootDir, framework.publicDir) : null;
  for (const root of roots) {
    if (root === sourcePublicDir) return "none";
    if (root.includes(`${path.sep}.next${path.sep}server`)) return "none";
    if (/^(?:client|public|static)$/.test(path.basename(root)) && (await exists(path.join(root, "..", "server")))) {
      return "none";
    }
    if (await exists(path.join(root, "_worker.js"))) return "none";
  }
  if (report.pages.length + (report.skipped?.length ?? 0) <= 1) return "assets";
  for (const root of roots) {
    if (await exists(path.join(root, "200.html"))) return "assets";
    const redirects = await fsp.readFile(path.join(root, "_redirects"), "utf8").catch(() => "");
    if (/^[^#\n]*\s200!?\s*$/m.test(redirects)) return "assets";
  }
  return "all";
}

/** Read the site's own sitemaps from the build, following one level of sitemap index. */
async function readLocalSitemaps(
  locations: string[],
  roots: string[],
  basePath: string,
): Promise<{ urls: string[]; complete: boolean } | null> {
  const urls = new Set<string>();
  let complete = true;
  let readAny = false;
  const seen = new Set<string>();
  const visit = async (location: string, depth: number): Promise<void> => {
    if (seen.has(location)) return;
    seen.add(location);
    const pathname = safePathname(location);
    const file = pathname && (await findInBuild(pathForms(pathname, basePath), roots));
    const xml = file ? await fsp.readFile(file, "utf8").catch(() => null) : null;
    if (xml === null || !/<(?:\w+:)?(?:urlset|sitemapindex)\b/i.test(xml)) {
      complete = false;
      return;
    }
    readAny = true;
    const parsed = parseSitemapXml(xml);
    for (const url of parsed.urls) urls.add(url);
    if (parsed.sitemaps.length > 0 && depth > 0) complete = false;
    else for (const child of parsed.sitemaps) await visit(child, depth + 1);
  };
  for (const location of locations) await visit(location, 0);
  return readAny ? { urls: [...urls], complete } : null;
}

/** The site's host and subpath, from --site-url or the home page's canonical or og:url. */
function siteLocation(report: AuditReport, siteUrl?: string): { host: string | null; basePath: string } {
  const home = report.pages.find((p) => pageKey(p.path) === "");
  const explicit = siteUrl && !/^https?:\/\//i.test(siteUrl) ? `https://${siteUrl}` : siteUrl;
  const url = publicUrl(explicit) ?? publicUrl(home?.meta.canonical) ?? publicUrl(home?.meta.url);
  if (url) return { host: hostOf(url), basePath: new URL(url).pathname.replace(/\/(?:index\.html?)?$/i, "") };
  const anyPage = report.pages.map((p) => publicUrl(p.meta.canonical)).find((u) => u !== null);
  return { host: hostOf(anyPage), basePath: "" };
}

/** A URL path as served from the domain root and, for subpath sites, from the build root. */
function pathForms(pathname: string, basePath: string): string[] {
  if (!basePath) return [pathname];
  if (pathname === basePath) return ["/", pathname];
  return pathname.startsWith(`${basePath}/`) ? [pathname.slice(basePath.length), pathname] : [pathname];
}

/** One key for "/about", "/about/", "/about.html" and "/about/index.html". */
function pageKey(pagePath: string): string {
  return safeDecode(pagePath)
    .replace(/^\/+|\/+$/g, "")
    .replace(/(?:^|\/)index\.html?$/i, "")
    .replace(/\.html?$/i, "");
}

async function existsInBuild(pathnames: string[], roots: string[]): Promise<boolean> {
  const candidates = pathnames.flatMap((p) => {
    const clean = p.replace(/\/+$/, "");
    return clean ? [clean, `${clean}.html`, `${clean}/index.html`] : ["/index.html"];
  });
  return (await findInBuild(candidates, roots)) !== null;
}

async function findInBuild(pathnames: string[], roots: string[]): Promise<string | null> {
  for (const root of roots) {
    for (const pathname of pathnames) {
      const file = path.join(root, safeDecode(pathname));
      if (!isInsideDir(root, file)) continue;
      const stat = await fsp.stat(file).catch(() => null);
      if (stat?.isFile()) return file;
    }
  }
  return null;
}

async function exists(file: string): Promise<boolean> {
  return (await fsp.stat(file).catch(() => null)) !== null;
}

function publicUrl(value: string | null | undefined): string | null {
  return value && isHttpUrl(value) && !isLocalhostUrl(value) && !isPlaceholderUrl(value) ? value : null;
}

function hostOf(url: string | null | undefined): string | null {
  return url && isHttpUrl(url) ? new URL(url).host.replace(/^www\./, "") : null;
}

function safePathname(value: string): string | null {
  if (value.startsWith("/") && !value.startsWith("//")) return value;
  try {
    return new URL(value).pathname;
  } catch {
    return null;
  }
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function examples(items: string[]): string {
  const shown = items.slice(0, MAX_EXAMPLES).join(", ");
  return items.length > MAX_EXAMPLES ? `${shown}, +${items.length - MAX_EXAMPLES} more` : shown;
}
