import { issue } from "../codes.js";
import fs from "node:fs/promises";
import path from "node:path";
import { auditHtml } from "./html.js";
import { extractMetaWithStats } from "../meta/extract.js";
import { buildReport } from "./report.js";
import { isNextProject } from "../frameworks/detect.js";
import { createImageCache, type ImageProbeCache } from "../image/validate.js";
import { VERSION } from "../version.js";
import { mapWithConcurrency } from "../util/concurrency.js";
import { SKIP_DIR_NAMES } from "../util/fs.js";
import { isIgnoredPath } from "../util/glob.js";
import { isPreviewFile } from "../util/preview-file.js";
import type { AuditOptions, AuditReport, PageReport, SkippedPage } from "../types.js";

const PRIMARY_BUILD_DIR_NAMES = ["dist", "out", "build", ".output", "_site", "export"];
const BUILD_DIR_NAMES = [...PRIMARY_BUILD_DIR_NAMES, "public"];
const BUILD_DIR_SET = new Set(BUILD_DIR_NAMES);
const HUGO_MARKERS = ["hugo.toml", "hugo.yaml", "hugo.json", "config.toml", "config.yaml", "layouts", "content"];
const SPLIT_OUTPUT_DIR_NAMES = new Set(["client", "public", "static", "www"]);
const PAGE_CONCURRENCY = 8;

type ScanRoot = {
  dir: string;
  /** Optional static asset directory (e.g. Next.js public/) used for root-relative / site-url images. */
  assetDir?: string;
  /** Next.js prerender output: leave out the pages Next.js makes itself (see isNextInternalPage). */
  nextPrerender?: boolean;
};

const NEXT_PRERENDER_SUBDIRS = [
  path.join("server", "app"),
  path.join("server", "pages"),
];

export class NoHtmlFilesError extends Error {
  constructor(folder: string, hint?: string) {
    super(hint ? `No .html files found in ${folder}. ${hint}` : `No .html files found in ${folder}.`);
    this.name = "NoHtmlFilesError";
  }
}

/**
 * Scan a folder for .html files and audit each one.
 * Auto-detects standard build directories and split client/server outputs,
 * supports --ignore globs, and skips <meta http-equiv="refresh"> redirect stubs by default.
 */
export async function auditFolder(
  folder: string,
  options: AuditOptions = {},
): Promise<AuditReport> {
  const absFolder = path.resolve(folder);
  const stat = await fs.stat(absFolder).catch(() => null);
  if (!stat || !stat.isDirectory()) {
    throw new Error(`Folder not found: ${folder}`);
  }

  const roots = await resolveScanRoots(absFolder);
  if (roots.length === 0) {
    const hint = await missingHtmlHint(absFolder);
    throw new NoHtmlFilesError(folder, hint);
  }

  const tasks: Array<{ file: string; logical: string; baseDir: string }> = [];
  const skipped: SkippedPage[] = [];
  const seen = new Set<string>();
  let discoveredAny = false;

  for (const root of roots) {
    const rawFiles = await listHtmlFiles(root.dir);
    const files = root.nextPrerender ? rawFiles.filter((rel) => !isNextInternalPage(rel)) : rawFiles;
    const pathBase = roots.length === 1 || root.nextPrerender ? root.dir : absFolder;
    const baseDir = root.assetDir ?? root.dir;
    for (const rel of files) {
      const full = path.join(root.dir, rel);
      const logical = "/" + path.relative(pathBase, full).split(path.sep).join("/");
      if (seen.has(logical)) continue;
      seen.add(logical);
      discoveredAny = true;

      if (isIgnoredPath(logical, options.ignore)) {
        skipped.push({ path: logical, reason: "ignored" });
        continue;
      }

      if (options.maxPages !== undefined && tasks.length >= options.maxPages) {
        continue;
      }

      tasks.push({ file: full, logical, baseDir });
    }
  }

  if (!discoveredAny) {
    const hint = await missingHtmlHint(absFolder);
    throw new NoHtmlFilesError(folder, hint);
  }

  const imageCache = createImageCache();
  const concurrency = Math.max(1, options.concurrency ?? PAGE_CONCURRENCY);
  const outcomes = await mapWithConcurrency(tasks, concurrency, ({ file, logical, baseDir }) =>
    auditOnePage(file, logical, baseDir, absFolder, options, imageCache),
  );

  const pages: PageReport[] = [];
  for (const outcome of outcomes) {
    if ("skipped" in outcome) {
      skipped.push(outcome.skipped);
    } else {
      pages.push(outcome.page);
    }
  }

  pages.sort((a, b) => a.path.localeCompare(b.path));
  skipped.sort((a, b) => a.path.localeCompare(b.path));

  return buildReport(pages, {
    version: options.version ?? VERSION,
    type: "folder",
    input: folder,
    skipped,
  });
}

async function resolveScanRoots(absFolder: string): Promise<ScanRoot[]> {
  // Prefer standard build output directories first (e.g. Vite dist/, SvelteKit build/,
  // Eleventy _site/, Nuxt .output/public) so source templates like root index.html or
  // src/app.html are not audited alongside or instead of the built output.
  const isSiteRoot = await isPublishedSiteRoot(absFolder);
  const isNext = path.basename(absFolder) === ".next" || (await isNextProject(absFolder));
  for (const name of PRIMARY_BUILD_DIR_NAMES) {
    if (isNext && name === "out" && (await isStaleNextExport(absFolder))) continue;
    // On a published site a folder like build/ is the page /build/, unless it is a full site itself.
    if (isSiteRoot && !(await isPublishedSiteRoot(path.join(absFolder, name)))) continue;
    const found = await scanBuildSubdir(absFolder, name);
    if (found.length > 0) return found;
  }

  // In a Next.js project the prerendered pages are the site. Other HTML, such as a search engine
  // verification file in public/, must not replace them, even when every page is rendered on request.
  if (isNext) {
    const nextRoots = await resolveNextPrerenderRoots(absFolder);
    if (nextRoots.length > 0 || (await nextBuildTime(absFolder)) !== null) return nextRoots;
  }

  const direct = await listHtmlFiles(absFolder);
  if (direct.length > 0) {
    const buildRoots = nestedRootsFor(absFolder, direct, BUILD_DIR_SET);
    if (buildRoots) {
      const resolved: ScanRoot[] = [];
      for (const { dir, subPaths } of buildRoots) {
        const split = nestedRootsFor(dir, subPaths, SPLIT_OUTPUT_DIR_NAMES);
        resolved.push(...(split ? split.map((s) => ({ dir: s.dir })) : [{ dir }]));
      }
      return resolved;
    }

    // For Hugo projects (layouts/ + public/), prefer public/ over source templates.
    if (await hasAnyEntry(absFolder, HUGO_MARKERS)) {
      const pubRoots = await scanBuildSubdir(absFolder, "public");
      if (pubRoots.length > 0) return pubRoots;
    }

    const splitRoots = nestedRootsFor(absFolder, direct, SPLIT_OUTPUT_DIR_NAMES);
    if (splitRoots) return splitRoots.map((s) => ({ dir: s.dir }));
    return [{ dir: absFolder }];
  }

  const pubRoots = await scanBuildSubdir(absFolder, "public");
  if (pubRoots.length > 0) return pubRoots;

  return resolveNextPrerenderRoots(absFolder);
}

async function scanBuildSubdir(absFolder: string, name: string): Promise<ScanRoot[]> {
  const candidate = path.join(absFolder, name);
  try {
    const st = await fs.stat(candidate);
    if (!st.isDirectory()) return [];
    const html = await listHtmlFiles(candidate);
    if (html.length === 0) return [];
    const split = nestedRootsFor(candidate, html, SPLIT_OUTPUT_DIR_NAMES);
    return split ? split.map((s) => ({ dir: s.dir })) : [{ dir: candidate }];
  } catch {
    return [];
  }
}

/** True for a folder that is served as is: a home page with robots.txt or a sitemap beside it. */
async function isPublishedSiteRoot(folder: string): Promise<boolean> {
  return (
    (await hasAnyEntry(folder, ["index.html"])) && (await hasAnyEntry(folder, ["robots.txt", "sitemap.xml"]))
  );
}

async function hasAnyEntry(absFolder: string, names: string[]): Promise<boolean> {
  for (const name of names) {
    const st = await fs.stat(path.join(absFolder, name)).catch(() => null);
    if (st) return true;
  }
  return false;
}

/**
 * Find Next.js prerendered HTML under .next/server/app (and .next/server/pages) for projects
 * without a static export (./out), pairing it with ./public for local assets.
 */
async function resolveNextPrerenderRoots(absFolder: string): Promise<ScanRoot[]> {
  const isDotNext = path.basename(absFolder) === ".next";
  const nextDir = isDotNext ? absFolder : path.join(absFolder, ".next");
  const projectRoot = isDotNext ? path.dirname(absFolder) : absFolder;

  const nextStat = await fs.stat(nextDir).catch(() => null);
  if (!nextStat?.isDirectory()) return [];

  const publicDir = path.join(projectRoot, "public");
  const publicStat = await fs.stat(publicDir).catch(() => null);
  const assetDir = publicStat?.isDirectory() ? publicDir : undefined;

  const found: ScanRoot[] = [];
  for (const sub of NEXT_PRERENDER_SUBDIRS) {
    const candidate = path.join(nextDir, sub);
    const st = await fs.stat(candidate).catch(() => null);
    if (!st?.isDirectory()) continue;
    const html = (await listHtmlFiles(candidate)).filter((rel) => !isNextInternalPage(rel));
    if (html.length === 0) continue;
    found.push({ dir: candidate, assetDir, nextPrerender: true });
  }
  return found;
}

/**
 * Pages Next.js writes into .next/server by itself: _not-found, _global-error, _error, 404 and 500.
 * Nobody shares them, and the built-in ones have no card tags, so they would fail every healthy build.
 */
function isNextInternalPage(relativePath: string): boolean {
  return /^(?:_.*|404|500)\.html?$/i.test(path.basename(relativePath));
}

/** When `next build` last ran, or null if it never did. */
async function nextBuildTime(projectRoot: string): Promise<number | null> {
  const nextDir = path.basename(projectRoot) === ".next" ? projectRoot : path.join(projectRoot, ".next");
  return (await fs.stat(path.join(nextDir, "BUILD_ID")).catch(() => null))?.mtimeMs ?? null;
}

/** True when ./out is left over from before the last build, such as after removing `output: "export"`. */
async function isStaleNextExport(projectRoot: string): Promise<boolean> {
  const builtAt = await nextBuildTime(projectRoot);
  const exported = await fs.stat(path.join(projectRoot, "out", "index.html")).catch(() => null);
  if (builtAt === null || !exported || exported.mtimeMs >= builtAt) return false;
  return (await resolveNextPrerenderRoots(projectRoot)).length > 0;
}

/**
 * If every HTML file lives inside one of `allowedDirs`, group by those subfolders
 * so root-relative image paths resolve against the actual static output root.
 */
function nestedRootsFor(
  absFolder: string,
  relativeHtmlPaths: string[],
  allowedDirs: Set<string>,
): Array<{ dir: string; subPaths: string[] }> | null {
  const grouped = new Map<string, string[]>();
  for (const rel of relativeHtmlPaths) {
    const sepIdx = rel.indexOf(path.sep);
    if (sepIdx === -1) return null;
    const first = rel.slice(0, sepIdx);
    if (!allowedDirs.has(first)) return null;
    const rest = rel.slice(sepIdx + 1);
    (grouped.get(first) ?? grouped.set(first, []).get(first)!).push(rest);
  }
  if (grouped.size === 0) return null;
  return [...grouped.keys()]
    .sort()
    .map((seg) => ({ dir: path.join(absFolder, seg), subPaths: grouped.get(seg)! }));
}

async function missingHtmlHint(absFolder: string): Promise<string> {
  const nextDir = await fs.stat(path.join(absFolder, ".next")).catch(() => null);
  if (nextDir?.isDirectory()) {
    return "Detected Next.js (.next) without static HTML export (./out). Start your server and run shipcard http://localhost:3000 --site-url https://your-domain.com, or build with output: 'export'.";
  }
  const existing: string[] = [];
  for (const name of BUILD_DIR_NAMES) {
    try {
      const st = await fs.stat(path.join(absFolder, name));
      if (st.isDirectory()) existing.push(`./${name}`);
    } catch {
      // skip
    }
  }
  if (existing.length > 0) {
    return `Found ${existing.join(", ")} with no HTML inside. Build the site first or pass the output folder.`;
  }
  return "Pass a built site folder (for example ./dist, ./out, ./build, or ./public).";
}

/** List the site's HTML files, leaving out reports written by --preview so they never affect root detection. */
async function listHtmlFiles(absFolder: string): Promise<string[]> {
  const files: string[] = [];

  async function walk(dir: string): Promise<void> {
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (SKIP_DIR_NAMES.has(entry.name)) continue;
        await walk(path.join(dir, entry.name));
      } else if (entry.isFile() && /\.(html|htm)$/i.test(entry.name)) {
        files.push(path.relative(absFolder, path.join(dir, entry.name)));
      }
    }
  }

  await walk(absFolder);
  const isPreview = await mapWithConcurrency(files, PAGE_CONCURRENCY, (rel) => isPreviewFile(path.join(absFolder, rel)));
  return files.filter((_, i) => !isPreview[i]).sort();
}

async function auditOnePage(
  file: string,
  logicalPath: string,
  baseDir: string,
  searchRoot: string,
  options: AuditOptions,
  imageCache: ImageProbeCache,
): Promise<{ page: PageReport } | { skipped: SkippedPage }> {
  try {
    const html = await fs.readFile(file, "utf8");
    const extraction = extractMetaWithStats(html);
    if (!options.includeRedirects && extraction.isRedirect) {
      return { skipped: { path: logicalPath, reason: "redirect" } };
    }
    const page = await auditHtml(html, {
      extraction,
      source: file,
      path: logicalPath,
      sourceFile: file,
      baseDir,
      searchRoot,
      siteUrl: options.siteUrl,
      validateImages: options.validateImages,
      discovery: options.discovery,
      timeoutMs: options.timeoutMs,
      offline: options.offline,
      as: options.as,
      version: options.version,
      imageCache,
      fetchImpl: options.fetchImpl,
    });
    return { page };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { page: failedPage(logicalPath, file, message) };
  }
}

export function failedPage(logicalPath: string, source: string, reason: string): PageReport {
  return {
    path: logicalPath,
    source,
    score: 0,
    coverage: 0,
    status: "fail",
    meta: {
      title: null,
      description: null,
      image: null,
      url: null,
      type: null,
      siteName: null,
      canonical: null,
      twitterCard: null,
      twitterTitle: null,
      twitterDescription: null,
      twitterImage: null,
      raw: { titleTag: null, metaDescription: null, openGraph: {}, twitter: {}, links: {} },
    },
    image: null,
    images: [],
    checks: [],
    warnings: [
      issue("page-audit-failed", `Could not audit page: ${reason}`),
    ],
    platforms: [],
  };
}
