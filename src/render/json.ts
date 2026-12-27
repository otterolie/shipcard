import { fixesForPage } from "../fixes/suggest.js";
import type { Fix } from "../fixes/types.js";
import { discoveryTargetFile, sourceFilesForPage } from "../frameworks/detect.js";
import {
  MAX_IMAGE_BYTES,
  RECOMMENDED_IMAGE_HEIGHT,
  RECOMMENDED_IMAGE_WIDTH,
  WHATSAPP_MAX_IMAGE_BYTES,
} from "../limits.js";
import type {
  AuditReport,
  PageReport,
  PageSignalSummary,
  Severity,
  Warning,
} from "../types.js";

// JSON output, shaped so a script or an AI agent can act on it without
// reading the terminal output: every page lists its fixes with snippets, and
// `actions` groups the same fix across pages, biggest score gain first.

export const SCHEMA_VERSION = "1" as const;

export type ImageSpec = {
  width: number;
  height: number;
  aspectRatio: string;
  formats: readonly string[];
  maxBytes: number;
  whatsappMaxBytes: number;
  suggestedDir?: string;
};

/** One fix to make, with every page it applies to. */
export type JsonAction = {
  id: string;
  label: string;
  /** Why it matters and what to change. */
  explain: string;
  /** Framework-specific instructions for creating an asset or applying this fix. */
  how?: string;
  /** HTML to paste into <head>, when the fix is a tag. */
  snippet?: string;
  /** Score points this recovers on each page (0 for site-wide/discoverability actions). */
  weight: number;
  /** Logical page paths, e.g. "/blog/post.html". */
  pages: string[];
  /** Files on disk, for folder and file audits. */
  files: string[];
  /** Detected source files in the project repo (when a framework is detected). */
  sourceFiles?: string[];
};

export type JsonPage = PageReport & {
  fixes: Fix[];
  sourceFiles?: string[];
};

export type JsonReport = Omit<AuditReport, "pages"> & {
  schemaVersion: typeof SCHEMA_VERSION;
  pages: JsonPage[];
  actions: JsonAction[];
};

/** A page issue in --brief output. `platform` is set for platform-specific warnings. */
export type BriefIssue = Warning & { platform?: string };

export type BriefPage = {
  path: string;
  /** File on disk, or the URL that was fetched. */
  source: string;
  score: number;
  coverage: number;
  status: PageReport["status"];
  issues: BriefIssue[];
  fixes: Array<Pick<Fix, "id" | "label" | "weight" | "snippet" | "how">>;
  signals?: PageSignalSummary;
  sourceFiles?: string[];
  notScored?: PageReport["notScored"];
};

export type BriefReport = Pick<
  AuditReport,
  | "tool"
  | "version"
  | "createdAt"
  | "target"
  | "summary"
  | "siteWarnings"
  | "skipped"
  | "discoverability"
  | "framework"
> & {
  schemaVersion: typeof SCHEMA_VERSION;
  actions: JsonAction[];
  pages: BriefPage[];
  /** Present when at least one page needs a new or resized og:image. */
  imageSpec?: ImageSpec;
};

export type JsonReportOptions = {
  /** Omit passing pages from `pages[]` (summary and actions still cover the full audit). */
  failuresOnly?: boolean;
  /** Production origin used to format suggested URLs. */
  siteUrl?: string;
};

/** The full report plus fixes per page and grouped actions. */
export function toJsonReport(report: AuditReport, options: JsonReportOptions = {}): JsonReport {
  const allPages: JsonPage[] = report.pages.map((page) => {
    const entry: JsonPage = {
      ...page,
      fixes: fixesForPage(page, report, { siteUrl: options.siteUrl }),
    };
    if (report.framework) {
      const src = sourceFilesForPage(report.framework, page.path);
      if (src.length > 0) entry.sourceFiles = src;
    }
    return entry;
  });
  const actions = [
    ...groupActions(allPages),
    ...siteAndDiscoveryActions(report),
  ];
  const pages = options.failuresOnly ? allPages.filter((p) => p.status !== "pass") : allPages;
  return { schemaVersion: SCHEMA_VERSION, ...report, pages, actions };
}

/**
 * A compact report for agents: no raw tags, per-platform previews or info
 * notes, just what is wrong on each page, how to fix it, and the grouped actions.
 */
export function toBriefReport(report: AuditReport, options: JsonReportOptions = {}): BriefReport {
  const full = toJsonReport(report, options);
  const brief: BriefReport = {
    schemaVersion: SCHEMA_VERSION,
    tool: report.tool,
    version: report.version,
    createdAt: report.createdAt,
    target: report.target,
    summary: report.summary,
    actions: full.actions,
    pages: full.pages.map((page) => {
      const bp: BriefPage = {
        path: page.path,
        source: page.source,
        score: page.score,
        coverage: page.coverage,
        status: page.status,
        issues: briefIssues(page),
        fixes: page.fixes.map(({ id, label, weight, snippet, how }) => ({
          id,
          label,
          weight,
          ...(snippet !== undefined ? { snippet } : {}),
          ...(how !== undefined ? { how } : {}),
        })),
      };
      if (page.signals) bp.signals = page.signals;
      if (page.sourceFiles) bp.sourceFiles = page.sourceFiles;
      if (page.notScored) bp.notScored = page.notScored;
      return bp;
    }),
  };
  if (report.siteWarnings) brief.siteWarnings = report.siteWarnings;
  if (report.skipped) brief.skipped = report.skipped;
  if (report.discoverability) brief.discoverability = report.discoverability;
  if (report.framework) brief.framework = report.framework;
  const spec = buildImageSpecIfNeeded(report);
  if (spec) brief.imageSpec = spec;
  return brief;
}

const SEVERITY_RANK: Record<Severity, number> = { error: 0, warning: 1, info: 2 };

function briefIssues(page: PageReport): BriefIssue[] {
  const seen = new Set<string>();
  const out: BriefIssue[] = [];
  const add = (w: Warning, platform?: string) => {
    if (w.severity === "info") return;
    const key = `${w.code}\u0000${w.message}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push(platform ? { ...w, platform } : w);
  };
  for (const w of page.warnings) add(w);
  for (const preview of page.platforms) {
    for (const w of preview.warnings) add(w, preview.label);
  }
  return out.sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]);
}

const IMAGE_SPEC_CODES = new Set([
  "missing-og-image",
  "og-image-not-found",
  "og-image-unreadable",
  "og-image-svg",
  "og-image-avif",
  "og-image-too-small",
  "og-image-aspect-ratio",
  "og-image-too-large",
  "whatsapp-image-too-large",
]);

const SKIPPED_DISCOVERY_INFO_CODES = new Set([
  "robots-blocks-ai-training",
  "robots-sitemap-missing",
  "robots-txt-missing",
]);

function groupActions(pages: JsonPage[]): JsonAction[] {
  const byKey = new Map<string, JsonAction & { _sourceSet: Set<string> }>();
  for (const page of pages) {
    for (const fix of page.fixes) {
      const key = `${fix.id}\u0000${fix.label}`;
      let action = byKey.get(key);
      if (!action) {
        action = {
          id: fix.id,
          label: fix.label,
          explain: fix.explain,
          weight: fix.weight,
          pages: [],
          files: [],
          _sourceSet: new Set(),
        };
        if (fix.how) action.how = fix.how;
        if (fix.snippet) action.snippet = fix.snippet;
        byKey.set(key, action);
      } else if (fix.weight > action.weight) {
        action.weight = fix.weight;
      }
      action.pages.push(page.path);
      if (isFilePath(page.source)) action.files.push(page.source);
      if (page.sourceFiles) {
        for (const sf of page.sourceFiles) action._sourceSet.add(sf);
      }
    }
  }
  return [...byKey.values()]
    .map(({ _sourceSet, ...action }) => {
      if (_sourceSet.size > 0) action.sourceFiles = [..._sourceSet].slice(0, 8);
      return action;
    })
    .sort(
      (a, b) => b.weight * b.pages.length - a.weight * a.pages.length || b.pages.length - a.pages.length,
    );
}

function siteAndDiscoveryActions(report: AuditReport): JsonAction[] {
  const actions: JsonAction[] = [];
  const fw = report.framework;

  for (const sw of report.siteWarnings ?? []) {
    actions.push({
      id: `fix-site-${sw.code}`,
      label:
        sw.code === "duplicate-site-title"
          ? "Give each page a unique og:title"
          : "Give each page a unique og:description",
      explain: sw.hint ?? sw.message,
      weight: 0,
      pages: sw.pages,
      files: [],
      ...(fw?.metadataFiles.length ? { sourceFiles: fw.metadataFiles } : {}),
    });
  }

  for (const w of report.discoverability?.warnings ?? []) {
    if (w.severity === "info" && SKIPPED_DISCOVERY_INFO_CODES.has(w.code)) continue;
    const targetFile = discoveryTargetFile(w.code, fw);
    actions.push({
      id: `fix-discovery-${w.code}`,
      label: discoveryLabel(w.code),
      explain: `${w.message}${w.hint ? ` ${w.hint}` : ""}`,
      weight: 0,
      pages: [],
      files: [],
      ...(targetFile ? { sourceFiles: [targetFile] } : {}),
    });
  }

  return actions;
}

function discoveryLabel(code: string): string {
  switch (code) {
    case "robots-blocks-all":
      return "Unblock crawlers in robots.txt (confirm with user first)";
    case "robots-blocks-ai-search":
      return "Allow search & AI search crawlers in robots.txt (confirm with user first)";
    case "sitemap-missing":
      return "Add /sitemap.xml and reference it in robots.txt";
    case "sitemap-url-not-found":
      return "Remove dead URLs from the sitemap";
    case "sitemap-url-noindex":
      return "Remove noindex pages from the sitemap";
    case "sitemap-url-not-canonical":
      return "List canonical URLs in the sitemap";
    case "sitemap-pages-missing":
      return "Add missing pages to the sitemap";
    case "llms-txt-broken-link":
      return "Fix broken links in /llms.txt";
    case "llms-txt-missing":
      return "Add /llms.txt guide for AI assistants";
    case "llms-txt-invalid":
      return "Fix /llms.txt format";
    default:
      return `Fix ${code}`;
  }
}

function buildImageSpecIfNeeded(report: AuditReport): ImageSpec | undefined {
  const needsImage = report.pages.some(
    (p) =>
      p.warnings.some((w) => IMAGE_SPEC_CODES.has(w.code)) ||
      p.platforms.some((pl) => pl.warnings.some((w) => IMAGE_SPEC_CODES.has(w.code))),
  );
  if (!needsImage) return undefined;
  return {
    width: RECOMMENDED_IMAGE_WIDTH,
    height: RECOMMENDED_IMAGE_HEIGHT,
    aspectRatio: "1.91:1",
    formats: ["png", "jpeg", "webp"],
    maxBytes: MAX_IMAGE_BYTES,
    whatsappMaxBytes: WHATSAPP_MAX_IMAGE_BYTES,
    ...(report.framework?.publicDir ? { suggestedDir: report.framework.publicDir } : {}),
  };
}

function isFilePath(source: string): boolean {
  return !/^[a-z][a-z0-9+.-]*:\/\//i.test(source) && !source.startsWith("<");
}
