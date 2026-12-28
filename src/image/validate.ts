import { issue } from "../codes.js";
import fsSync from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { imageSize } from "image-size";
import type { ImageAudit, Warning } from "../types.js";
import {
  DEFAULT_PROBE_TIMEOUT_MS,
  MAX_IMAGE_ASPECT,
  MAX_IMAGE_BYTES,
  MAX_IMAGE_FETCH_BYTES,
  MIN_IMAGE_ASPECT,
  MIN_SQUARE_IMAGE_ASPECT,
  MIN_LARGE_IMAGE_HEIGHT,
  RECOMMENDED_IMAGE_HEIGHT,
  RECOMMENDED_IMAGE_WIDTH,
  WHATSAPP_MAX_IMAGE_BYTES,
} from "../limits.js";
import { findFileElsewhere } from "../util/fs.js";
import { describeFetchError, isUnknownHostError, USER_AGENT } from "../util/http.js";
import { formatBytes } from "../util/text.js";
import { isDataUrl, isHttpUrl, isLocalhostUrl, isRelativeReference, type ResolveContext, resolveReference, stripQueryAndHash } from "../util/url.js";

/** Initial byte range fetched for remote images so multi-MB files only transfer their header. */
const RANGE_PROBE_BYTES = 64 * 1024;

/** Image formats recognized by image-size that social platforms can plausibly encounter. */
const SUPPORTED_IMAGE_FORMATS = new Set(["png", "jpg", "jpeg", "webp", "gif", "svg", "avif"]);

export type ImageProbeResult = {
  found: boolean;
  contentType: string | null;
  width: number | null;
  height: number | null;
  sizeBytes: number | null;
  format: string | null;
  decodeFailed?: boolean;
  errorKind?: ImageErrorKind;
  errorDetail?: string;
  /** HTTP status when errorKind is "http-error". */
  httpStatus?: number;
};

type ImageErrorKind = "http-error" | "network-error" | "unknown-host" | "not-file" | "not-found" | "no-permission" | "too-large-aborted";

export type ImageProbeCache = {
  probes: Map<string, Promise<ImageProbeResult>>;
  elsewhere: Map<string, Promise<string | null>>;
};

export function createImageCache(): ImageProbeCache {
  return { probes: new Map(), elsewhere: new Map() };
}

export type ValidateImageOptions = ResolveContext & {
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  label?: string;
  offline?: boolean;
  /** Optional custom User-Agent string (e.g. from `--as <bot>`) for remote image fetches. */
  userAgent?: string;
  cache?: ImageProbeCache;
  /** Allow 1:1 square aspect ratios without warning (e.g. twitter:card="summary"). */
  allowSquare?: boolean;
};

/** Resolve an og:image / twitter:image reference, load it, and read its dimensions. */
export async function validateImage(
  source: string,
  options: ValidateImageOptions = {},
): Promise<ImageAudit> {
  const label = options.label ?? "og:image";
  const warnings: Warning[] = [];

  if (isRelativeReference(source)) {
    warnings.push(issue("og-image-relative", `${label} is relative ("${source}"). Use an absolute https:// URL in production.`));
  }

  if (isLocalhostUrl(source)) {
    warnings.push(issue("og-image-localhost", `${label} points to localhost ("${source}").`));
  } else if (/^http:\/\//i.test(source)) {
    warnings.push(issue("og-image-insecure", `${label} uses http:// ("${source}"). Use https:// to avoid mixed-content blocks.`));
  }

  const { resolved, external, blocked } = resolveReference(source, options);

  if (!external && !blocked && isHttpUrl(source)) {
    warnings.push(issue("og-image-local-map", `${label} URL maps to local file ${resolved}.`));
  }

  if (external && !blocked && isHttpUrl(source) && options.baseDir && !options.offline) {
    const host = safeHost(source);
    warnings.push(issue("og-image-external-host", host
        ? `${label} points to external host ${host} (fetched live, not from this folder). Use --offline to skip remote fetches.`
        : `${label} is a remote URL (fetched live, not from this folder). Use --offline to skip remote fetches.`));
  }

  const audit: ImageAudit = {
    source,
    resolvedSource: resolved,
    found: false,
    external,
    contentType: null,
    width: null,
    height: null,
    sizeBytes: null,
    format: null,
    warnings,
  };

  if (blocked) {
    warnings.push(issue("og-image-not-found", `${label} could not be resolved safely ("${source}").`));
    return audit;
  }

  if (isDataUrl(resolved)) {
    warnings.push(issue("og-image-data-uri", `${label} is a data URI. Social crawlers require an http(s) image URL.`));
    return audit;
  }

  if (external && isHttpUrl(resolved) && options.offline) {
    const host = safeHost(resolved);
    warnings.push(issue("og-image-offline", host
        ? `${label} points to ${host} with no matching file in this folder. Skipped live fetch (--offline).`
        : `${label} is remote with no matching local file. Skipped live fetch (--offline).`));
    if (options.searchRoot) {
      const pathname = safePathname(resolved);
      const hint =
        pathname &&
        (await elsewhereWarning(label, pathname, options.searchRoot, options.baseDir, options.cache));
      if (hint) warnings.push(hint);
    }
    return audit;
  }

  const probe = await probeWithCache(resolved, external, options);

  if (!probe.found) {
    if (probe.errorKind === "too-large-aborted") {
      audit.found = true;
      audit.sizeBytes = probe.sizeBytes;
      audit.contentType = probe.contentType;
      warnings.push(
        issue(
          "og-image-too-large",
          `${label} exceeds ${formatBytes(MAX_IMAGE_FETCH_BYTES)} (recommended max: ${Math.round(MAX_IMAGE_BYTES / (1024 * 1024))} MB). Download skipped.`,
        ),
      );
      return audit;
    }

    if (probe.errorKind === "http-error") {
      warnings.push(issue("og-image-not-found", httpErrorMessage(label, resolved, probe.httpStatus ?? 0) + notDeployedHint(options)));
    } else if (probe.errorKind === "unknown-host") {
      warnings.push(issue("og-image-not-found", `${label} points to a host that does not exist: ${safeHost(resolved) ?? resolved}. Check the URL for typos.`));
    } else if (probe.errorKind === "network-error") {
      // A network failure says nothing about the site, so it is not reported as a missing image.
      const host = safeHost(resolved);
      warnings.push(issue("og-image-fetch-error", `${label} could not be fetched${host ? ` from ${host}` : ""}: ${probe.errorDetail}. It was not checked.${notDeployedHint(options)}`));
    } else if (probe.errorKind === "no-permission") {
      warnings.push(issue("og-image-not-found", `${label} exists at ${resolved}, but shipcard does not have permission to read it.`));
    } else if (probe.errorKind === "not-file") {
      warnings.push(issue("og-image-not-found", `${label} is not a file: ${resolved}`));
    } else {
      warnings.push(issue("og-image-not-found", `${label} not found at ${resolved}.`));
      if (!external && source.startsWith("/") && options.searchRoot) {
        const hint = await elsewhereWarning(
          label,
          stripQueryAndHash(source),
          options.searchRoot,
          options.baseDir,
          options.cache,
        );
        if (hint) warnings.push(hint);
      }
    }
    return audit;
  }

  audit.found = true;
  audit.sizeBytes = probe.sizeBytes;
  audit.contentType = probe.contentType;
  audit.width = probe.width;
  audit.height = probe.height;
  audit.format = probe.format;

  if (probe.decodeFailed) {
    warnings.push(issue("og-image-unreadable", `${label} could not be decoded.`));
  }

  if (audit.contentType && !audit.contentType.startsWith("image/")) {
    warnings.push(issue("og-image-bad-content-type", `${label} content type is "${audit.contentType}", expected image/*.`));
  }

  const isSvg = audit.format === "svg" || audit.contentType === "image/svg+xml";
  if (isSvg) {
    warnings.push(issue("og-image-svg", `${label} is an SVG. Most social platforms require PNG, JPEG, or WebP.`));
  }

  if (audit.format === "avif" || audit.contentType === "image/avif") {
    warnings.push(issue("og-image-avif", `${label} is AVIF. Several social platforms (including X and LinkedIn) do not reliably render AVIF previews; use PNG, JPEG, or WebP.`));
  }

  if (audit.width !== null && audit.height !== null) {
    if (audit.width < RECOMMENDED_IMAGE_WIDTH || audit.height < MIN_LARGE_IMAGE_HEIGHT) {
      warnings.push(issue("og-image-too-small", `${label} is ${audit.width}x${audit.height}. Recommended: ${RECOMMENDED_IMAGE_WIDTH}x${RECOMMENDED_IMAGE_HEIGHT}.`));
    }

    if (!isSvg && audit.height > 0) {
      const ratio = audit.width / audit.height;
      const minAspect = options.allowSquare ? MIN_SQUARE_IMAGE_ASPECT : MIN_IMAGE_ASPECT;
      if (ratio < minAspect || ratio > MAX_IMAGE_ASPECT) {
        warnings.push(
          issue(
            "og-image-aspect-ratio",
            `${label} aspect ratio is ${ratio.toFixed(2)}:1 (${audit.width}x${audit.height}). Most platforms crop to ~1.91:1 (${RECOMMENDED_IMAGE_WIDTH}x${RECOMMENDED_IMAGE_HEIGHT}).`,
          ),
        );
      }
    }
  }

  if (audit.sizeBytes !== null && audit.sizeBytes > MAX_IMAGE_BYTES) {
    warnings.push(
      issue(
        "og-image-too-large",
        `${label} is ${formatBytes(audit.sizeBytes)}. Recommended max: ${Math.round(MAX_IMAGE_BYTES / (1024 * 1024))} MB.`,
      ),
    );
  }

  return audit;
}

function probeWithCache(
  resolved: string,
  external: boolean,
  options: ValidateImageOptions,
): Promise<ImageProbeResult> {
  const uaKey = external ? (options.userAgent ?? USER_AGENT) : "";
  const key = `${external ? "ext" : "local"}:${uaKey}:${resolved}`;
  const cached = options.cache?.probes.get(key);
  if (cached) return cached;

  const promise = probeImage(resolved, external, options).then((res) => {
    if (res.errorKind === "network-error" && options.cache?.probes.get(key) === promise) {
      options.cache.probes.delete(key);
    }
    return res;
  });
  options.cache?.probes.set(key, promise);
  return promise;
}

async function probeImage(
  resolved: string,
  external: boolean,
  options: ValidateImageOptions,
): Promise<ImageProbeResult> {
  const loaded = await loadImageBuffer(resolved, external, options);
  if ("errorKind" in loaded) {
    return {
      found: false,
      contentType: loaded.contentType ?? null,
      width: null,
      height: null,
      sizeBytes: loaded.sizeBytes ?? null,
      format: null,
      errorKind: loaded.errorKind,
      errorDetail: loaded.errorDetail,
      ...(loaded.httpStatus !== undefined ? { httpStatus: loaded.httpStatus } : {}),
    };
  }

  let width: number | null = null;
  let height: number | null = null;
  let format: string | null = null;
  let contentType = loaded.contentType;
  let decodeFailed = false;

  try {
    const meta = imageSize(loaded.buffer);
    const rawType = meta.type?.toLowerCase() ?? null;
    const normalizedType = rawType === "avis" ? "avif" : rawType;
    if (!normalizedType || !SUPPORTED_IMAGE_FORMATS.has(normalizedType)) {
      decodeFailed = true;
      format = normalizedType;
    } else {
      const swap = meta.orientation !== undefined && meta.orientation >= 5 && meta.orientation <= 8;
      width = (swap ? meta.height : meta.width) ?? null;
      height = (swap ? meta.width : meta.height) ?? null;
      format = normalizedType;
      if (!contentType) {
        if (normalizedType === "jpg") contentType = "image/jpeg";
        else if (normalizedType === "svg") contentType = "image/svg+xml";
        else contentType = `image/${normalizedType}`;
      }
    }
  } catch {
    decodeFailed = true;
  }

  return {
    found: true,
    contentType,
    width,
    height,
    sizeBytes: loaded.sizeBytes ?? loaded.buffer.length,
    format,
    decodeFailed,
  };
}

async function elsewhereWarning(
  label: string,
  relativePath: string,
  searchRoot: string,
  skipDir?: string,
  cache?: ImageProbeCache,
): Promise<Warning | null> {
  const clean = relativePath.replace(/^\/+/, "");
  if (!clean) return null;

  const cacheKey = `${searchRoot}\0${skipDir ?? ""}\0${clean}`;
  let lookup = cache?.elsewhere.get(cacheKey);
  if (!lookup) {
    lookup = findFileElsewhere(searchRoot, clean, skipDir);
    cache?.elsewhere.set(cacheKey, lookup);
  }
  const found = await lookup;
  if (!found) return null;
  const display = "./" + path.relative(searchRoot, found).split(path.sep).join("/");
  return issue("og-image-found-elsewhere", `${label} was not found here, but exists at ${display}. Try pointing shipcard at that subfolder.`);
}

function safePathname(url: string): string | null {
  try {
    return decodeURIComponent(new URL(url).pathname);
  } catch {
    return null;
  }
}

function safeHost(url: string): string | null {
  try {
    return new URL(url).hostname;
  } catch {
    return null;
  }
}

/** Why a live image URL failed, worded by HTTP status. */
function httpErrorMessage(label: string, url: string, status: number): string {
  const host = safeHost(url) ?? url;
  if (status === 401 || status === 403) {
    return `${label} returned HTTP ${status} from ${host}: the server refused the request, and social crawlers will likely be refused too. Check CDN, WAF or hotlink-protection rules for this path.`;
  }
  if (status === 404 || status === 410) {
    return `${label} returned HTTP ${status}: there is no file at ${url}.`;
  }
  if (status === 429) {
    return `${label} returned HTTP 429 from ${host}: the server is rate limiting requests, which can also block social crawlers.`;
  }
  if (status >= 500) {
    return `${label} returned HTTP ${status} from ${host}: a server error.`;
  }
  return `${label} returned HTTP ${status} from ${host}.`;
}

/** Folder and file audits check a build that may not be deployed yet; live URLs may 404 until it is. */
function notDeployedHint(options: ValidateImageOptions): string {
  return options.baseDir ? " If this site is not deployed yet, use --offline or --no-images." : "";
}

type LoadResult =
  | { buffer: Buffer; contentType: string | null; sizeBytes?: number }
  | {
      errorKind: ImageErrorKind;
      errorDetail?: string;
      httpStatus?: number;
      sizeBytes?: number | null;
      contentType?: string | null;
    };

async function loadImageBuffer(
  resolved: string,
  external: boolean,
  options: ValidateImageOptions,
): Promise<LoadResult> {
  if (external) {
    if (!isHttpUrl(resolved)) return { errorKind: "not-found" };
    try {
      return await fetchImageBuffer(resolved, options);
    } catch (err) {
      // The live page loaded, so the network works and the image's host really does not exist.
      // Without a live page the machine may just be offline.
      if (options.sourceUrl && isUnknownHostError(err)) return { errorKind: "unknown-host" };
      return {
        errorKind: "network-error",
        errorDetail: describeFetchError(err, { timeoutMs: options.timeoutMs ?? DEFAULT_PROBE_TIMEOUT_MS }),
      };
    }
  }

  try {
    const stat = await fs.stat(resolved);
    if (!stat.isFile()) return { errorKind: "not-file" };
    if (stat.size > MAX_IMAGE_FETCH_BYTES) {
      return { errorKind: "too-large-aborted", sizeBytes: stat.size, contentType: null };
    }
    return { buffer: await fs.readFile(resolved), contentType: null, sizeBytes: stat.size };
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    return { errorKind: code === "EACCES" || code === "EPERM" ? "no-permission" : "not-found" };
  }
}

async function fetchImageBuffer(
  url: string,
  options: ValidateImageOptions,
): Promise<LoadResult> {
  // First try a 64 KB Range probe so multi-MB images don't need a full download
  // when the header already tells us dimensions, format, and total byte size.
  const ranged = await fetchOnce(url, options, true);
  if ("retryFull" in ranged) {
    const full = await fetchOnce(url, options, false);
    if ("retryFull" in full) return { errorKind: "network-error", errorDetail: "Unexpected range retry" };
    return full;
  }
  return ranged;
}

async function fetchOnce(
  url: string,
  options: ValidateImageOptions,
  useRange: boolean,
): Promise<LoadResult | { retryFull: true }> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? DEFAULT_PROBE_TIMEOUT_MS);
  try {
    const headers: Record<string, string> = { "user-agent": options.userAgent ?? USER_AGENT };
    if (useRange) headers.range = `bytes=0-${RANGE_PROBE_BYTES - 1}`;

    const response = await fetchImpl(url, {
      redirect: "follow",
      signal: controller.signal,
      headers,
    });
    if (useRange && response.status === 416) {
      controller.abort();
      return { retryFull: true };
    }
    if (!response.ok) {
      controller.abort();
      return { errorKind: "http-error", httpStatus: response.status, errorDetail: `HTTP ${response.status}` };
    }
    const contentType = response.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() || null;

    if (useRange && response.status === 206) {
      const range = parseContentRange(response.headers.get("content-range"));
      if (!range || range.start !== 0) {
        controller.abort();
        return { retryFull: true };
      }
      if (range.total !== null && range.total > MAX_IMAGE_FETCH_BYTES) {
        controller.abort();
        return { errorKind: "too-large-aborted", sizeBytes: range.total, contentType };
      }
      const partial = await readBoundedBytes(response, controller, RANGE_PROBE_BYTES * 2);
      if ("aborted" in partial) {
        return { retryFull: true };
      }
      if (range.total === null) {
        return { retryFull: true };
      }
      // If we got the entire file already (smaller than the range window), no retry needed.
      if (partial.buffer.length >= range.total) {
        return { buffer: partial.buffer, contentType, sizeBytes: range.total };
      }
      // Check if the header bytes alone decode cleanly into dimensions.
      try {
        const meta = imageSize(partial.buffer);
        if (meta.width && meta.height && meta.type !== "svg") {
          return { buffer: partial.buffer, contentType, sizeBytes: range.total };
        }
      } catch {
        // Header spans past 64 KB (e.g. large EXIF/ICC block); fall back to a full capped fetch.
      }
      return { retryFull: true };
    }

    const declaredLength = Number(response.headers.get("content-length"));
    if (Number.isFinite(declaredLength) && declaredLength > MAX_IMAGE_FETCH_BYTES) {
      controller.abort();
      return { errorKind: "too-large-aborted", sizeBytes: declaredLength, contentType };
    }

    const body = await readBoundedBytes(response, controller, MAX_IMAGE_FETCH_BYTES);
    if ("aborted" in body) {
      return { errorKind: "too-large-aborted", sizeBytes: body.total, contentType };
    }
    return { buffer: body.buffer, contentType };
  } finally {
    clearTimeout(timer);
  }
}

async function readBoundedBytes(
  response: Response,
  controller: AbortController,
  maxBytes: number,
): Promise<{ buffer: Buffer } | { aborted: true; total: number }> {
  if (response.body && typeof response.body.getReader === "function") {
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) {
          controller.abort();
          await reader.cancel().catch(() => {});
          return { aborted: true, total };
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    return { buffer: Buffer.concat(chunks) };
  }

  const buf = Buffer.from(await response.arrayBuffer());
  if (buf.length > maxBytes) {
    return { aborted: true, total: buf.length };
  }
  return { buffer: buf };
}

export type ImageAssessment = ImageAudit & {
  meetsRecommended: boolean;
  whatsappSafe: boolean | null;
  recommended: {
    width: number;
    height: number;
    aspectRatio: string;
    formats: string[];
    maxBytes: number;
    whatsappMaxBytes: number;
  };
};

/** Validate a standalone image path or URL and evaluate it against social-card recommendations. */
export async function assessImage(
  source: string,
  options: { timeoutMs?: number; fetchImpl?: typeof fetch } = {},
): Promise<ImageAssessment> {
  let result: ImageAudit;
  if (isHttpUrl(source)) {
    result = await validateImage(source, options);
  } else {
    const absPath = path.resolve(source);
    let realPath = absPath;
    try {
      realPath = fsSync.realpathSync(absPath);
    } catch {
      // Missing file: let validateImage report og-image-not-found cleanly.
    }
    const raw = await validateImage(path.basename(realPath), {
      ...options,
      baseDir: path.dirname(realPath),
    });
    result = {
      ...raw,
      source: absPath,
      resolvedSource: absPath,
      warnings: raw.warnings.filter((w) => w.code !== "og-image-relative"),
    };
  }
  const ratio = result.width && result.height ? result.width / result.height : 0;
  const aspectOk = ratio >= MIN_IMAGE_ASPECT && ratio <= MAX_IMAGE_ASPECT;
  const recommendedFormat =
    result.format !== null &&
    (result.format === "png" || result.format === "jpg" || result.format === "jpeg" || result.format === "webp");
  const meetsRecommended =
    result.found &&
    result.width !== null &&
    result.height !== null &&
    result.width >= RECOMMENDED_IMAGE_WIDTH &&
    result.height >= MIN_LARGE_IMAGE_HEIGHT &&
    aspectOk &&
    recommendedFormat &&
    (result.sizeBytes === null || result.sizeBytes <= MAX_IMAGE_BYTES);
  const whatsappSafe = result.sizeBytes !== null ? result.sizeBytes <= WHATSAPP_MAX_IMAGE_BYTES : null;
  return {
    ...result,
    meetsRecommended,
    whatsappSafe,
    recommended: {
      width: RECOMMENDED_IMAGE_WIDTH,
      height: RECOMMENDED_IMAGE_HEIGHT,
      aspectRatio: "1.91:1",
      formats: ["png", "jpeg", "webp"],
      maxBytes: MAX_IMAGE_BYTES,
      whatsappMaxBytes: WHATSAPP_MAX_IMAGE_BYTES,
    },
  };
}

/** Parse a Content-Range header like "bytes 0-65535/3145728" or "bytes 0-65535/*". */
function parseContentRange(header: string | null): { start: number; total: number | null } | null {
  if (!header) return null;
  const match = header.trim().match(/^bytes\s+(\d+)-(\d+)\/(\d+|\*)$/i);
  if (!match) return null;
  const start = Number(match[1]);
  if (!Number.isFinite(start) || start < 0) return null;
  if (match[3] === "*") return { start, total: null };
  const total = Number(match[3]);
  return Number.isFinite(total) && total >= 0 ? { start, total } : null;
}
