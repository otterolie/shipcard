import fs from "node:fs";
import path from "node:path";
import { URL } from "node:url";
import { isInsideDir } from "./fs.js";

const LOCALHOST_HOSTS = new Set(["localhost", "127.0.0.1", "0.0.0.0", "::1"]);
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
  if (/\[[^\]]*\]/.test(trimmed)) return true;
  try {
    const host = new URL(trimmed).hostname.toLowerCase();
    return PLACEHOLDER_HOSTS.has(host);
  } catch {
    return false;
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

export function stripQueryAndHash(value: string): string {
  return value.split(/[?#]/, 1)[0];
}

export function isAbsoluteUrl(value: string): boolean {
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(value) || value.startsWith("//");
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
    return LOCALHOST_HOSTS.has(new URL(value).hostname);
  } catch {
    return false;
  }
}

export function isDataUrl(value: string): boolean {
  return value.startsWith("data:");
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
): { resolved: string; external: boolean; localPath?: string } {
  if (isDataUrl(reference)) return { resolved: reference, external: false };

  if (reference.startsWith("//") || isAbsoluteUrl(reference)) {
    const normalized = reference.startsWith("//") ? `https:${reference}` : reference;
    if (isHttpUrl(normalized)) {
      const local = localFileForHttpUrl(normalized, ctx.baseDir, ctx.siteUrl);
      if (local) return { resolved: local, external: false, localPath: local };
      const devMapped = mapSiteUrlToDevServer(normalized, ctx.siteUrl, ctx.sourceUrl);
      if (devMapped) return { resolved: devMapped, external: true };
    }
    return { resolved: normalized, external: true };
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
    return { resolved: reference, external: false };
  }

  const dirBase = ctx.sourceFile ? path.dirname(ctx.sourceFile) : ctx.baseDir;
  if (dirBase) {
    const resolved = path.resolve(dirBase, cleanRef);
    const rootBoundary = ctx.baseDir ?? dirBase;
    if (isInsideDir(rootBoundary, resolved)) {
      return { resolved, external: false, localPath: resolved };
    }
    return { resolved: reference, external: false };
  }

  return { resolved: reference, external: false };
}

/**
 * Map https://host/path/to/img.png to baseDir/path/to/img.png (or baseDir/public/...)
 * when the file exists inside baseDir.
 */
export function localFileForHttpUrl(url: string, baseDir?: string, siteUrl?: string): string | null {
  if (!baseDir) return null;
  let pathname: string;
  try {
    pathname = decodeURIComponent(new URL(url).pathname);
  } catch {
    return null;
  }
  if (!pathname || pathname === "/") return null;

  const pathsToTry = [pathname];
  if (siteUrl) {
    try {
      const sitePath = new URL(isHttpUrl(siteUrl) ? siteUrl : `https://${siteUrl}`).pathname.replace(/\/+$/, "");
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

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
