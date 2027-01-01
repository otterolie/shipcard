import { issue } from "../codes.js";
import { summarize } from "./summarize.js";
import type {
  AuditReport,
  PageReport,
  SiteWarning,
  SkippedPage,
  TargetType,
} from "../types.js";

export function buildReport(
  pages: PageReport[],
  opts: {
    version: string;
    type: TargetType;
    input: string;
    skipped?: SkippedPage[];
    /** Sitemap audits: how many unique page URLs the sitemap listed. */
    sitemapUrls?: { count: number; partial: boolean };
  },
): AuditReport {
  // Only multi-page audits leave noindex pages out of the summary; a single
  // page is always scored, or its report would have no score at all.
  const multiPage = opts.type === "folder" || opts.type === "sitemap" || opts.type === "urls";
  if (!multiPage) {
    for (const page of pages) delete page.notScored;
  }

  const summary = summarize(pages);
  const skipped = opts.skipped && opts.skipped.length > 0 ? opts.skipped : undefined;
  if (skipped) summary.skipped = skipped.length;
  if (opts.sitemapUrls) {
    summary.sitemapUrls = opts.sitemapUrls.count;
    if (opts.sitemapUrls.partial) summary.sitemapUrlsPartial = true;
  }

  const scored = pages.filter((p) => !p.notScored);
  const siteWarnings = scored.length >= 2 ? findCrossPageWarnings(scored) : [];

  const report: AuditReport = {
    tool: "shipcard",
    version: opts.version,
    createdAt: new Date().toISOString(),
    target: { type: opts.type, input: opts.input },
    summary,
    pages,
  };
  if (siteWarnings.length > 0) report.siteWarnings = siteWarnings;
  if (skipped) report.skipped = skipped;
  return report;
}

/** Detect identical titles or descriptions repeated across multiple pages. */
export function findCrossPageWarnings(pages: PageReport[]): SiteWarning[] {
  const warnings: SiteWarning[] = [];
  collectDuplicates(pages, "title", "duplicate-site-title", (p) => p.meta.title, warnings);
  collectDuplicates(
    pages,
    "description",
    "duplicate-site-description",
    (p) => p.meta.description,
    warnings,
  );
  return warnings;
}

function collectDuplicates(
  pages: PageReport[],
  label: string,
  code: "duplicate-site-title" | "duplicate-site-description",
  getter: (p: PageReport) => string | null,
  out: SiteWarning[],
): void {
  const byValue = new Map<string, string[]>();
  for (const page of pages) {
    const value = getter(page)?.trim();
    if (!value) continue;
    (byValue.get(value) ?? byValue.set(value, []).get(value)!).push(page.path);
  }

  for (const [value, paths] of byValue) {
    if (paths.length < 2) continue;
    const preview = value.length > 60 ? value.slice(0, 59) + "…" : value;
    out.push({
      ...issue(code, `${paths.length} pages share the same ${label}: "${preview}"`),
      pages: paths,
    });
  }
}
