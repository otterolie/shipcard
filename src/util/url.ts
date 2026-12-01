import fs from "node:fs";
import path from "node:path";
import { URL } from "node:url";
import { isInsideDir } from "./fs.js";

const LOCALHOST_HOSTS = new Set(["localhost", "127.0.0.1", "0.0.0.0", "::1"]);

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
};

/**
 * Resolve an image reference against its HTML's location.
 * When baseDir is set, absolute http(s) URLs map to local files by pathname if present.
 */
export function resolveReference(
  reference: string,
  ctx: ResolveContext,
): { resolved: string; external: boolean; localPath?: string } {
  if (isDataUrl(reference)) return { resolved: reference, external: false };

  if (reference.startsWith("//")) {
    const https = `https:${reference}`;
    const local = localFileForHttpUrl(https, ctx.baseDir);
    if (local) return { resolved: local, external: false, localPath: local };
    return { resolved: https, external: true };
  }

  if (isAbsoluteUrl(reference)) {
    if (isHttpUrl(reference)) {
      const local = localFileForHttpUrl(reference, ctx.baseDir);
      if (local) return { resolved: local, external: false, localPath: local };
    }
    return { resolved: reference, external: true };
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
export function localFileForHttpUrl(url: string, baseDir?: string): string | null {
  if (!baseDir) return null;
  let pathname: string;
  try {
    pathname = decodeURIComponent(new URL(url).pathname);
  } catch {
    return null;
  }
  if (!pathname || pathname === "/") return null;

  const candidates = [
    path.resolve(baseDir, "." + pathname),
    path.resolve(baseDir, "public", "." + pathname),
  ];

  for (const candidate of candidates) {
    if (!isInsideDir(baseDir, candidate)) continue;
    try {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return candidate;
      }
    } catch {
      // try next
    }
  }
  return null;
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
