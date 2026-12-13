import type { AuditReport, PageReport } from "../types.js";

/**
 * Compute aggregate counts, rounded mean score, and minimum score for a list of
 * pages. Pages marked `notScored` (noindex pages in multi-page audits) are left
 * out of every number and counted in `notScored` instead.
 */
export function summarize(allPages: PageReport[]): AuditReport["summary"] {
  const pages = allPages.filter((p) => !p.notScored);
  const notScored = allPages.length - pages.length;
  const extra = notScored > 0 ? { notScored } : {};
  if (pages.length === 0) {
    return { score: 0, minScore: 0, coverage: 0, pagesScanned: 0, passed: 0, warnings: 0, failed: 0, ...extra };
  }
  let total = 0;
  let coverage = 0;
  let minScore = pages[0].score;
  let passed = 0;
  let warnings = 0;
  let failed = 0;
  for (const p of pages) {
    total += p.score;
    coverage += p.coverage;
    if (p.score < minScore) minScore = p.score;
    if (p.status === "pass") passed++;
    else if (p.status === "warn") warnings++;
    else failed++;
  }
  return {
    score: Math.round(total / pages.length),
    minScore,
    coverage: Math.round(coverage / pages.length),
    pagesScanned: pages.length,
    passed,
    warnings,
    failed,
    ...extra,
  };
}
