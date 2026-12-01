import { fixesForPage } from "../fixes/suggest.js";
import type { Fix } from "../fixes/types.js";
import type { AuditReport, PageReport, Severity, Warning } from "../types.js";

// JSON output, shaped so a script or an AI agent can act on it without
// reading the terminal output: every page lists its fixes with snippets, and
// `actions` groups the same fix across pages, biggest score gain first.

/** One fix to make, with every page it applies to. */
export type JsonAction = {
  id: string;
  label: string;
  /** Why it matters and what to change. */
  explain: string;
  /** HTML to paste into <head>, when the fix is a tag. */
  snippet?: string;
  /** Score points this recovers on each page. */
  weight: number;
  /** Logical page paths, e.g. "/blog/post.html". */
  pages: string[];
  /** Files on disk, for folder and file audits. */
  files: string[];
};

export type JsonPage = PageReport & { fixes: Fix[] };

export type JsonReport = Omit<AuditReport, "pages"> & {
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
  status: PageReport["status"];
  issues: BriefIssue[];
  fixes: Array<Pick<Fix, "id" | "label" | "weight" | "snippet">>;
};

export type BriefReport = Pick<
  AuditReport,
  "tool" | "version" | "createdAt" | "target" | "summary" | "siteWarnings" | "skipped" | "discoverability"
> & {
  actions: JsonAction[];
  pages: BriefPage[];
};

/** The full report plus fixes per page and grouped actions. */
export function toJsonReport(report: AuditReport): JsonReport {
  const pages = report.pages.map((page) => ({ ...page, fixes: fixesForPage(page, report) }));
  return { ...report, pages, actions: groupActions(pages) };
}

/**
 * A compact report for agents: no raw tags, per-platform previews or info
 * notes, just what is wrong on each page, how to fix it, and the grouped actions.
 */
export function toBriefReport(report: AuditReport): BriefReport {
  const full = toJsonReport(report);
  const brief: BriefReport = {
    tool: report.tool,
    version: report.version,
    createdAt: report.createdAt,
    target: report.target,
    summary: report.summary,
    actions: full.actions,
    pages: full.pages.map((page) => ({
      path: page.path,
      source: page.source,
      score: page.score,
      status: page.status,
      issues: briefIssues(page),
      fixes: page.fixes.map(({ id, label, weight, snippet }) => ({ id, label, weight, snippet })),
    })),
  };
  if (report.siteWarnings) brief.siteWarnings = report.siteWarnings;
  if (report.skipped) brief.skipped = report.skipped;
  if (report.discoverability) brief.discoverability = report.discoverability;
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

function groupActions(pages: JsonPage[]): JsonAction[] {
  const byKey = new Map<string, JsonAction>();
  for (const page of pages) {
    for (const fix of page.fixes) {
      const key = `${fix.id}\u0000${fix.snippet ?? fix.label}`;
      let action = byKey.get(key);
      if (!action) {
        action = {
          id: fix.id,
          label: fix.label,
          explain: fix.explain,
          weight: fix.weight,
          pages: [],
          files: [],
        };
        if (fix.snippet) action.snippet = fix.snippet;
        byKey.set(key, action);
      }
      action.pages.push(page.path);
      if (isFilePath(page.source)) action.files.push(page.source);
    }
  }
  return [...byKey.values()].sort(
    (a, b) => b.weight * b.pages.length - a.weight * a.pages.length || b.pages.length - a.pages.length,
  );
}

function isFilePath(source: string): boolean {
  return !/^[a-z][a-z0-9+.-]*:\/\//i.test(source) && !source.startsWith("<");
}
