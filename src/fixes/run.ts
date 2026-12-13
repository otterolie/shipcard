import fsp from "node:fs/promises";
import path from "node:path";
import { audit } from "../index.js";
import type { Fix } from "./types.js";
import { applyFixes } from "./apply.js";
import { fixesForPage } from "./suggest.js";
import { isHttpUrl } from "../util/url.js";

export type FixSiteOptions = {
  dryRun?: boolean;
  siteUrl?: string;
  ignore?: string[];
  includeRedirects?: boolean;
  maxPages?: number;
};

export type FixPageOutcome = {
  path: string;
  file: string;
  applied: Array<{ id: string; label: string }>;
  needsCopy: Array<{ id: string; label: string; reason: string }>;
  changed: boolean;
  diff?: string;
};

export type FixSiteResult = {
  target: string;
  dryRun: boolean;
  filesScanned: number;
  filesChanged: number;
  appliedCount: number;
  needsCopyCount: number;
  pages: FixPageOutcome[];
};

const BRACKET_PLACEHOLDER = /\[[^\]]+\]/;

/**
 * Splice safe tag fixes into static HTML files inside `target` (a folder or .html file).
 * Never writes bracketed placeholders ("needs your copy"), never writes outside `target`,
 * and refuses to overwrite a file whose mtime changed since it was read.
 */
export async function fixSite(
  target: string,
  options: FixSiteOptions = {},
): Promise<FixSiteResult> {
  if (target === "-" || isHttpUrl(target)) {
    throw new Error("shipcard fix only works on local static HTML files or folders.");
  }

  const absTarget = path.resolve(target);
  const stat = await fsp.stat(absTarget).catch(() => null);
  if (!stat) {
    throw new Error(`Target not found: ${target}`);
  }
  const allowedRoot = stat.isDirectory() ? absTarget : path.dirname(absTarget);

  const report = await audit(absTarget, {
    offline: true,
    discovery: false,
    siteUrl: options.siteUrl,
    ignore: options.ignore,
    includeRedirects: options.includeRedirects,
    maxPages: options.maxPages,
  });

  const dryRun = !!options.dryRun;
  const pages: FixPageOutcome[] = [];
  let filesChanged = 0;
  let appliedCount = 0;
  let needsCopyCount = 0;

  for (const page of report.pages) {
    if (page.notScored) continue;
    const absFile = path.resolve(page.source);
    if (!isInsideDir(allowedRoot, absFile)) {
      throw new Error(`Refusing to modify file outside target folder: ${page.source}`);
    }

    const beforeStat = await fsp.stat(absFile);
    const original = await fsp.readFile(absFile, "utf8");

    const allFixes = fixesForPage(page, report, { siteUrl: options.siteUrl });
    const safeFixes: Fix[] = [];
    const needsCopy: FixPageOutcome["needsCopy"] = [];

    for (const fix of allFixes) {
      if (!fix.snippet) continue;
      if (BRACKET_PLACEHOLDER.test(fix.snippet)) {
        const reason = fix.snippet.includes("[your-domain.com]")
          ? "needs your production domain (pass --site-url https://...)"
          : "needs your copy";
        needsCopy.push({ id: fix.id, label: fix.label, reason });
        continue;
      }
      safeFixes.push(fix);
    }

    needsCopyCount += needsCopy.length;

    if (safeFixes.length === 0) {
      pages.push({
        path: page.path,
        file: absFile,
        applied: [],
        needsCopy,
        changed: false,
      });
      continue;
    }

    const patched = applyFixes(original, safeFixes);
    const changed = patched !== original;
    const applied = changed ? safeFixes.map(({ id, label }) => ({ id, label })) : [];

    if (changed) {
      filesChanged++;
      appliedCount += applied.length;
      if (!dryRun) {
        const currentStat = await fsp.stat(absFile);
        if (currentStat.mtimeMs !== beforeStat.mtimeMs) {
          throw new Error(`Refusing to overwrite ${absFile}: file changed on disk during audit.`);
        }
        await fsp.writeFile(absFile, patched, "utf8");
      }
    }

    const relLabel = path.relative(allowedRoot, absFile).split(path.sep).join("/") || path.basename(absFile);
    pages.push({
      path: page.path,
      file: absFile,
      applied,
      needsCopy,
      changed,
      ...(changed && dryRun ? { diff: unifiedDiff(relLabel, original, patched) } : {}),
    });
  }

  return {
    target,
    dryRun,
    filesScanned: pages.length,
    filesChanged,
    appliedCount,
    needsCopyCount,
    pages,
  };
}

function isInsideDir(root: string, candidate: string): boolean {
  const rel = path.relative(root, candidate);
  return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel)
    ? true
    : path.resolve(root) === path.resolve(candidate);
}

/** Minimal zero-dependency unified diff generator for --dry-run previews. */
export function unifiedDiff(filename: string, before: string, after: string): string {
  const a = before.split(/\r?\n/);
  const b = after.split(/\r?\n/);

  // Trim common prefix and suffix to keep the diff hunk focused.
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;

  let endA = a.length - 1;
  let endB = b.length - 1;
  while (endA >= start && endB >= start && a[endA] === b[endB]) {
    endA--;
    endB--;
  }

  const ctx = 2;
  const hunkStartA = Math.max(0, start - ctx);
  const hunkEndA = Math.min(a.length - 1, endA + ctx);
  const hunkStartB = Math.max(0, start - ctx);
  const hunkEndB = Math.min(b.length - 1, endB + ctx);

  const countA = hunkEndA - hunkStartA + 1;
  const countB = hunkEndB - hunkStartB + 1;

  const lines: string[] = [
    `--- a/${filename}`,
    `+++ b/${filename}`,
    `@@ -${hunkStartA + 1},${countA} +${hunkStartB + 1},${countB} @@`,
  ];

  for (let i = hunkStartA; i < start; i++) lines.push(` ${a[i]}`);
  for (let i = start; i <= endA; i++) lines.push(`-${a[i]}`);
  for (let i = start; i <= endB; i++) lines.push(`+${b[i]}`);
  for (let i = endA + 1; i <= hunkEndA; i++) lines.push(` ${a[i]}`);

  return lines.join("\n") + "\n";
}
