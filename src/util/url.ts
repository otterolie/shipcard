import fs from "node:fs";
import path from "node:path";
import { URL } from "node:url";
import { isInsideDir } from "./fs.js";

const LOCALHOST_HOSTS = new Set(["localhost", "127.0.0.1", "0.0.0.0", "::1", "::"]);
const PLACEHOLDER_HOSTS = new Set([
  "your-site.com",
  "www.your-site.com",
  "yoursite.com",
  "www.yoursite.com",
  "your-domain.com",
  "www.your-domain.com",
  "yourdomain.com",
  "www.yourdomain.com",
  "my-site.com",
  "mysite.com",
]);

export function isPlaceholderUrl(value: string | null | undefined): boolean {
  if (!value) return false;
  const trimmed = value.trim();
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    if (PLACEHOLDER_HOSTS.has(host)) return true;
    // Check brackets in path/query/hash (not IPv6 host literals like http://[::1]:3000/)
    const withoutHost = parsed.pathname + parsed.search + parsed.hash;
    return /\[[^\]]*\]/.test(withoutHost);
  } catch {
    return /\[[^\]]*\]/.test(trimmed);
  }
}

export function normalizeSiteOrigin(siteUrl: string | undefined): string | null {
  if (!siteUrl) return null;
  const trimmed = siteUrl.trim();
  if (!trimmed) return null;
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const u = new URL(candidate);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    return u.origin;
  } catch {
    return null;
  }
}

/** Like normalizeSiteOrigin, but keeps the path for sites served from a subfolder. */
export function normalizeSiteBaseUrl(raw: string | undefined): string | null {
  if (!raw?.trim()) return null;
  const trimmed = raw.trim();
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const u = new URL(candidate);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    const pathname = u.pathname.replace(/\/+$/, "");
    return pathname && pathname !== "/" ? `${u.origin}${pathname}` : u.origin;
  } catch {
    return null;
  }
}

export function stripQueryAndHash(value: string): string {
  return value.split(/[?#]/, 1)[0];
}

function isAbsoluteUrl(value: string): boolean {
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(value) || value.startsWith("//");
}

export function hostnameOf(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    return new URL(value).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

export function isHttpUrl(value: string): boolean {
  try {
    const u = new URL(value);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

export function isSitemapUrl(value: string): boolean {
  if (!isHttpUrl(value)) return false;
  try {
    const pathname = new URL(value).pathname.toLowerCase();
    return pathname.endsWith(".xml") && pathname.includes("sitemap");
  } catch {
    return false;
  }
}

export function isLocalhostUrl(value: string | null | undefined): boolean {
  if (!value) return false;
  try {
    const rawHost = new URL(value).hostname.toLowerCase();
    const host = rawHost.startsWith("[") && rawHost.endsWith("]") ? rawHost.slice(1, -1) : rawHost;
    if (LOCALHOST_HOSTS.has(host)) return true;
    if (host.endsWith(".localhost")) return true;
    if (/^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
    return false;
  } catch {
    return false;
  }
}

export function isDataUrl(value: string): boolean {
  return /^data:/i.test(value);
}

export function isRelativeReference(value: string): boolean {
  return !isAbsoluteUrl(value) && !isDataUrl(value);
}

export function isRelativeOrPathOnly(value: string | null | undefined): boolean {
  if (!value) return false;
  if (isDataUrl(value)) return false;
  if (isHttpUrl(value)) return false;
  return true;
}

export type ResolveContext = {
  baseUrl?: string;
  baseDir?: string;
  sourceUrl?: string;
  sourceFile?: string;
  searchRoot?: string;
  siteUrl?: string;
};

/**
 * Resolve an image reference against its HTML's location.
 * When baseDir is set, absolute http(s) URLs map to local files by pathname if present.
 * When auditing a local dev server (sourceUrl is localhost) with siteUrl set,
 * production-origin image URLs map onto the local dev server so dynamic OG routes can be checked before deploy.
 */
export function resolveReference(
  reference: string,
  ctx: ResolveContext,
): { resolved: string; external: boolean; localPath?: string; blocked?: boolean } {
  if (isDataUrl(reference)) return { resolved: reference, external: false };

  if (reference.startsWith("//") || isAbsoluteUrl(reference)) {
    const normalized = reference.startsWith("//") ? `https:${reference}` : reference;
    if (isHttpUrl(normalized)) {
      const local = localFileForHttpUrl(normalized, ctx.baseDir, ctx.siteUrl);
      if (local) return { resolved: local, external: false, localPath: local };
      const devMapped = mapSiteUrlToDevServer(normalized, ctx.siteUrl, ctx.sourceUrl);
      if (devMapped) return { resolved: devMapped, external: true };
      return { resolved: normalized, external: true };
    }
    return { resolved: reference, external: true, blocked: true };
  }

  // Remote page audits resolve relative references against the page URL.
  const urlBase = ctx.sourceUrl ?? ctx.baseUrl;
  if (urlBase) {
    try {
      return { resolved: new URL(reference, urlBase).toString(), external: true };
    } catch {
      // fall through to filesystem
    }
  }

  const cleanRef = safeDecode(stripQueryAndHash(reference));

  // Root-relative paths anchor at baseDir, not the HTML file's directory.
  if (cleanRef.startsWith("/") && ctx.baseDir) {
    const resolved = path.resolve(ctx.baseDir, "." + cleanRef);
    if (isInsideDir(ctx.baseDir, resolved)) {
      return { resolved, external: false, localPath: resolved };
    }
    return { resolved: reference, external: false, blocked: true };
  }

  const dirBase = ctx.sourceFile ? path.dirname(ctx.sourceFile) : ctx.baseDir;
  if (dirBase) {
    const resolved = path.resolve(dirBase, cleanRef);
    const rootBoundary = ctx.baseDir ?? dirBase;
    if (isInsideDir(rootBoundary, resolved)) {
      return { resolved, external: false, localPath: resolved };
    }
    return { resolved: reference, external: false, blocked: true };
  }

  // No baseDir/sourceFile (e.g. stdin): never read arbitrary filesystem paths.
  return { resolved: reference, external: false, blocked: true };
}

/**
 * Map https://host/path/to/img.png to baseDir/path/to/img.png (or baseDir/public/...)
 * when the file exists inside baseDir. When siteUrl is set, only URLs matching siteUrl's
 * origin are mapped locally so external CDN images aren't hijacked by coincidental local files.
 */
export function localFileForHttpUrl(url: string, baseDir?: string, siteUrl?: string): string | null {
  if (!baseDir) return null;
  let parsedUrl: URL;
  let pathname: string;
  try {
    parsedUrl = new URL(url);
    pathname = decodeURIComponent(parsedUrl.pathname);
  } catch {
    return null;
  }
  if (!pathname || pathname === "/") return null;

  const pathsToTry = [pathname];
  if (siteUrl) {
    try {
      const siteParsed = new URL(isHttpUrl(siteUrl) ? siteUrl : `https://${siteUrl}`);
      if (parsedUrl.origin.toLowerCase() !== siteParsed.origin.toLowerCase()) {
        return null;
      }
      const sitePath = siteParsed.pathname.replace(/\/+$/, "");
      if (sitePath && sitePath !== "/" && pathname.startsWith(sitePath + "/")) {
        pathsToTry.push(pathname.slice(sitePath.length));
      }
    } catch {
      // ignore invalid siteUrl
    }
  }

  for (const p of pathsToTry) {
    const candidates = [
      path.resolve(baseDir, "." + p),
      path.resolve(baseDir, "public", "." + p),
    ];
    for (const candidate of candidates) {
      if (!isInsideDir(baseDir, candidate)) continue;
      try {
        if (fs.statSync(candidate).isFile()) return candidate;
      } catch {
        // try next
      }
    }
  }
  return null;
}

function mapSiteUrlToDevServer(
  reference: string,
  siteUrl?: string,
  sourceUrl?: string,
): string | null {
  if (!siteUrl || !sourceUrl || !isLocalhostUrl(sourceUrl)) return null;
  const siteOrigin = normalizeSiteOrigin(siteUrl);
  if (!siteOrigin) return null;
  try {
    const refUrl = new URL(reference);
    if (refUrl.origin !== siteOrigin) return null;
    const devOrigin = new URL(sourceUrl).origin;
    return `${devOrigin}${refUrl.pathname}${refUrl.search}`;
  } catch {
    return null;
  }
}

export function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
