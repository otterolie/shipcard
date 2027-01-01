import * as ansi from "./ansi.js";
import type {
  AuditReport,
  CardLayout,
  Discoverability,
  PageReport,
  PageStatus,
  PlatformPreview,
  Warning,
} from "../types.js";
import { publicPageUrl, refreshLinks } from "../platforms/refresh.js";
import { formatBytes } from "../util/text.js";
import { joinWords } from "../util/text.js";
import { goldGaps } from "../audit/gold.js";
import { SEARCH_ACCESS_LABELS } from "../audit/verdict.js";
import { statusFromScore } from "../scoring/score.js";
import { fixesForPage } from "../fixes/suggest.js";
import type { Fix } from "../fixes/types.js";

const SEVERITY_ORDER: Record<Warning["severity"], number> = { error: 0, warning: 1, info: 2 };

function statusPaint(status: PageStatus): { icon: string; label: string } {
  if (status === "pass") return { icon: ansi.green("✓"), label: ansi.green("Pass") };
  if (status === "warn") return { icon: ansi.yellow("⚠"), label: ansi.yellow("Warn") };
  return { icon: ansi.red("✕"), label: ansi.red("Fail") };
}

const CARD_LAYOUT_LABELS: Record<CardLayout, string> = {
  large: "Large image card",
  summary: "Summary card",
  inline: "Inline preview",
  none: "Text only",
};

export type RenderTerminalOptions = {
  color?: boolean;
  /** Hide passing pages from the multi-page summary table. */
  failuresOnly?: boolean;
  /** Expand repeated path-prefix groups instead of collapsing them into one row. */
  verbose?: boolean;
  /** Production site origin used when generating suggested fix tags. */
  siteUrl?: string;
};

/** Render an AuditReport for terminal output. Pass `{ color: false }` for plain text files. */
export function renderTerminal(report: AuditReport, options: RenderTerminalOptions = {}): string {
  const lines = [ansi.bold(ansi.cyan("shipcard")), "", `Target: ${report.target.input}`];
  if (report.summary.verdict) lines.push("", ansi.bold(report.summary.verdict), "");
  const isMulti = ["folder", "sitemap", "urls"].includes(report.target.type);
  let output = isMulti
    ? renderMulti(report, lines, !!options.failuresOnly, !!options.verbose, options.siteUrl)
    : renderSingle(report, lines, options.siteUrl);
  if (report.discoverability) output += renderDiscoverability(report.discoverability);
  return options.color === false ? ansi.stripAnsi(output) : output;
}

function renderMulti(
  report: AuditReport,
  lines: string[],
  failuresOnly: boolean,
  verbose: boolean,
  siteUrl?: string,
): string {
  const overall = statusFromScore(report.summary.score);
  const tally = [
    `${report.summary.passed} pass`,
    `${report.summary.warnings} warn`,
    `${report.summary.failed} fail`,
  ];
  if (report.summary.skipped) tally.push(`${report.summary.skipped} skipped`);
  if (report.summary.notScored) tally.push(`${report.summary.notScored} noindex, not scored`);

  lines.push(`Pages: ${report.summary.pagesScanned} (${tally.join(", ")})`);
  const cutShort = sitemapCutShort(report);
  if (cutShort) lines.push(ansi.yellow(cutShort));
  if (report.summary.pagesScanned > 0) {
    const minNote =
      report.summary.pagesScanned >= 2 && report.summary.minScore !== report.summary.score
        ? ansi.dim(` (min ${report.summary.minScore})`)
        : "";
    lines.push(
      `Link preview: ${report.summary.score}/100${minNote} (${statusPaint(overall).label})${coverageNote(report.summary.coverage)}`,
    );
  }
  lines.push(...accessLine(report), ...goldLine(report));
  lines.push("");

  if (report.pages.length === 0) {
    lines.push(ansi.dim("No pages audited (all discovered pages were skipped)."));
    lines.push("");
    return lines.join("\n");
  }

  const visiblePages = failuresOnly
    ? report.pages.filter((p) => p.status !== "pass")
    : report.pages;

  lines.push(ansi.bold("Pages:"));
  if (visiblePages.length === 0) {
    lines.push(ansi.green(`  All ${report.pages.length} pages passed.`));
  } else {
    const { rows, collapsedCount } = buildPageRows(visiblePages, verbose);
    const pathWidth = Math.min(54, Math.max(12, ...rows.map((r) => r.displayPath.length)));
    for (const row of rows) {
      const { icon, label } = statusPaint(row.status);
      if (row.notScored) {
        lines.push(`${icon} ${row.displayPath.padEnd(pathWidth)}  ${ansi.dim("-".padEnd(4))}  ${ansi.dim("Not scored (noindex)")}`);
        continue;
      }
      const note = row.note ? `  ${ansi.dim(row.note)}` : "";
      lines.push(`${icon} ${row.displayPath.padEnd(pathWidth)}  ${row.scoreText.padEnd(4)}  ${label}${note}`);
    }
    if (collapsedCount > 0) {
      lines.push(ansi.dim(`  ${collapsedCount} pages collapsed by path pattern (pass --verbose to list all).`));
    }
    const hidden = report.pages.length - visiblePages.length;
    if (hidden > 0) {
      lines.push(ansi.dim(`  ${hidden} passing page(s) hidden (--failures-only).`));
    }
  }

  if (report.siteWarnings && report.siteWarnings.length > 0) {
    lines.push("", ansi.bold("Site issues:"));
    for (const w of report.siteWarnings) {
      lines.push(`  ${severityBullet(w)}${w.message}`);
      lines.push(ansi.dim(`    ${formatPathList(w.pages)}`));
    }
  }

  const groups = groupWarningSignatures(report.pages);
  const shared = groups.filter((g) => g.paths.length >= 2);
  const sharedKeys = new Set(shared.map((g) => g.key));

  if (shared.length > 0) {
    lines.push("", ansi.bold("Shared issues:"));
    for (const g of sortGroups(shared)) {
      lines.push(`  ${severityBullet(g.warning)}${g.paths.length} pages: ${g.warning.message}`);
      lines.push(ansi.dim(`    ${formatPathList(g.paths)}`));
    }
  }

  const sharedOnlyFailing: PageReport[] = [];
  for (const page of report.pages) {
    if (page.status === "pass") continue;
    const unique = page.warnings.filter((w) => !sharedKeys.has(warningKey(w)));
    if (unique.length === 0 && page.warnings.length > 0) {
      sharedOnlyFailing.push(page);
      continue;
    }

    lines.push("", ansi.bold(page.path));
    if (unique.length > 0) {
      lines.push(ansi.dim("Issues:"));
      for (const w of sortWarnings(unique)) {
        lines.push(`  ${severityBullet(w)}${w.message}`);
      }
    }
    appendFixHint(lines, page, report, siteUrl);
  }

  if (shared.length > 0 && sharedOnlyFailing.length > 0) {
    // Take the fixes from a scored page when there is one; noindex pages need fewer.
    const source = sharedOnlyFailing.find((p) => !p.notScored) ?? sharedOnlyFailing[0];
    lines.push("", ansi.dim("Fixes for the shared issues above:"));
    appendFixHint(lines, source, report, siteUrl);
  }

  lines.push("");
  return lines.join("\n");
}

function renderSingle(report: AuditReport, lines: string[], siteUrl?: string): string {
  const page = report.pages[0];
  if (!page) return [...lines, ansi.red("No page audited."), ""].join("\n");

  lines.push(`Link preview: ${page.score}/100 (${statusPaint(page.status).label})${coverageNote(page.coverage)}`);
  lines.push(...accessLine(report), ...goldLine(report));
  lines.push("");
  lines.push(ansi.bold("Checks:"));
  for (const c of page.checks) {
    const mark =
      c.status === "pass"
        ? ansi.green("✓")
        : c.status === "partial"
          ? ansi.yellow("◐")
          : c.status === "skipped"
            ? ansi.dim("–")
            : ansi.red("✕");
    const pts =
      c.status === "skipped"
        ? ansi.dim("(skipped)")
        : c.status === "partial"
          ? ansi.dim(`(${c.earned}/${c.weight})`)
          : ansi.dim(`(${c.weight})`);
    lines.push(`  ${mark} ${c.label} ${pts}`);
  }

  lines.push("", ansi.bold("Metadata:"));
  lines.push(formatField("title", page.meta.title));
  lines.push(formatField("description", page.meta.description));
  lines.push(formatField("og:image", page.meta.image));
  lines.push(formatField("og:url", page.meta.url));
  lines.push(formatField("canonical", page.meta.canonical));
  lines.push(formatField("twitter:card", page.meta.twitterCard));

  const images = page.images && page.images.length > 0 ? page.images : page.image ? [page.image] : [];
  if (images.length > 0) {
    lines.push("", ansi.bold(images.length > 1 ? "Images:" : "Image:"));
    for (const img of images) {
      lines.push(`  Source: ${img.resolvedSource}`);
      if (img.width && img.height) {
        lines.push(`  Dimensions: ${img.width}x${img.height}`);
      }
      if (img.sizeBytes !== null) lines.push(`  Size: ${formatBytes(img.sizeBytes)}`);
      if (img.contentType) lines.push(`  Content type: ${img.contentType}`);
    }
  }

  if (page.warnings.length > 0) {
    lines.push("", ansi.bold("Issues:"));
    for (const w of sortWarnings(page.warnings)) {
      lines.push(`  ${severityBullet(w)}${w.message}`);
    }
  }

  if (page.status !== "pass") {
    lines.push("");
    appendFixHint(lines, page, report, siteUrl);
  }

  if (page.platforms.length > 0) {
    lines.push("", ansi.bold("Platforms:"));
    for (const line of renderPlatformTable(page.platforms)) lines.push("  " + line);
  }

  const liveUrl = report.target.type === "url" ? publicPageUrl(page) : null;
  if (liveUrl) {
    lines.push("", ansi.bold("Refresh cached cards after a fix:"));
    for (const link of refreshLinks(liveUrl)) lines.push(`  ${link.label}: ${link.url}`);
  }

  lines.push("");
  return lines.join("\n");
}

function renderPlatformTable(platforms: PlatformPreview[]): string[] {
  const labelWidth = Math.max(...platforms.map((p) => p.label.length));
  const layoutWidth = Math.max(...platforms.map((p) => CARD_LAYOUT_LABELS[p.cardLayout].length));

  return platforms.map((p) => {
    const errors = p.warnings.filter((w) => w.severity === "error");
    const warns = p.warnings.filter((w) => w.severity === "warning");
    const notes = p.warnings.filter((w) => w.severity === "info");
    const icon =
      errors.length > 0 ? ansi.red("✕") : warns.length > 0 ? ansi.yellow("⚠") : ansi.green("✓");
    const label = p.label.padEnd(labelWidth);
    const layout = CARD_LAYOUT_LABELS[p.cardLayout].padEnd(layoutWidth);
    const truncated = [p.title, p.description].filter((f) => f.truncated).length;
    const truncatedNote = truncated > 0 ? ansi.dim(` (${truncated} truncated)`) : "";

    // Info notes (Pinterest prefers 2:3, LinkedIn caches) still say something useful per platform.
    const reason = errors[0]?.message ?? warns[0]?.message ?? notes[0]?.message ?? null;
    const reasonNote = reason ? ansi.dim(` - ${truncateText(reason, 85)}`) : "";

    return `${icon} ${label}  ${ansi.dim("→")} ${layout}${truncatedNote}${reasonNote}`;
  });
}

function truncateText(text: string, max: number): string {
  const one = text.replace(/\s+/g, " ").trim();
  return one.length > max ? one.slice(0, max - 1) + "…" : one;
}

function warningKey(w: Warning): string {
  return `${w.code}\0${w.message}`;
}

function groupWarningSignatures(
  pages: PageReport[],
): Array<{ key: string; warning: Warning; paths: string[] }> {
  const map = new Map<string, { key: string; warning: Warning; paths: string[] }>();
  for (const page of pages) {
    const seenOnPage = new Set<string>();
    for (const w of page.warnings) {
      const key = warningKey(w);
      if (seenOnPage.has(key)) continue;
      seenOnPage.add(key);
      const existing = map.get(key);
      if (existing) {
        existing.paths.push(page.path);
      } else {
        map.set(key, { key, warning: w, paths: [page.path] });
      }
    }
  }
  return [...map.values()];
}

function sortGroups(
  groups: Array<{ key: string; warning: Warning; paths: string[] }>,
): Array<{ key: string; warning: Warning; paths: string[] }> {
  return [...groups].sort((a, b) => {
    const sev = SEVERITY_ORDER[a.warning.severity] - SEVERITY_ORDER[b.warning.severity];
    if (sev !== 0) return sev;
    return b.paths.length - a.paths.length;
  });
}

function formatPathList(paths: string[], maxShow = 8): string {
  if (paths.length <= maxShow) return paths.join(", ");
  return `${paths.slice(0, maxShow).join(", ")}, +${paths.length - maxShow} more`;
}

function formatField(label: string, value: string | null): string {
  return value === null ? `  ${label}: ${ansi.dim("(missing)")}` : `  ${label}: ${value}`;
}

function severityBullet(w: Warning): string {
  if (w.severity === "error") return ansi.red("• ");
  if (w.severity === "warning") return ansi.yellow("• ");
  return ansi.dim("• ");
}

function sortWarnings(warnings: Warning[]): Warning[] {
  return [...warnings].sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
}

function appendFixHint(lines: string[], page: PageReport, report: AuditReport, siteUrl?: string): void {
  const fixes = fixesForPage(page, report, { siteUrl });
  if (fixes.length === 0) return;
  const points = fixes.reduce((s, f) => s + f.weight, 0);
  const target = Math.min(100, page.score + points);
  const headline =
    points > 0 ? `Fixes (${page.score} → ${target}, +${points}):` : "Fixes:";
  lines.push(ansi.bold(headline));
  const labelWidth = Math.max(...fixes.map((f) => f.label.length));
  for (const fix of fixes) {
    const weight = fix.weight > 0 ? ansi.cyan(`+${fix.weight}`.padStart(3)) : ansi.dim("  ·");
    lines.push(`  ${weight}  ${fix.label.padEnd(labelWidth)}  ${snippetPreview(fix)}`);
    if (fix.how) lines.push(`       ${ansi.dim(fix.how)}`);
  }
}

function snippetPreview(fix: Fix): string {
  if (!fix.snippet) return ansi.dim(truncateText(fix.explain, 70));
  return ansi.dim(truncateText(fix.snippet, 70));
}

type PageRow = {
  displayPath: string;
  scoreText: string;
  status: PageStatus;
  notScored?: boolean;
  note?: string;
};

const COLLAPSE_THRESHOLD = 5;

/** Collapse >=5 pages sharing a directory prefix, status, and non-info issue codes into one row. */
function buildPageRows(
  pages: PageReport[],
  verbose: boolean,
): { rows: PageRow[]; collapsedCount: number } {
  if (verbose || pages.length < COLLAPSE_THRESHOLD) {
    return {
      rows: pages.map((p) => ({
        displayPath: p.path,
        scoreText: String(p.score),
        status: p.status,
        notScored: !!p.notScored,
      })),
      collapsedCount: 0,
    };
  }

  const pageMeta = pages.map((p) => {
    if (p.notScored) return { page: p, prefix: null, key: null };
    const prefix = pathPrefix(p.path);
    if (!prefix) return { page: p, prefix: null, key: null };
    const codes = [
      ...new Set(p.warnings.filter((w) => w.severity !== "info").map((w) => w.code)),
    ].sort();
    return { page: p, prefix, key: `${prefix}\0${p.status}\0${codes.join(",")}` };
  });

  const groups = new Map<string, PageReport[]>();
  for (const { page, key } of pageMeta) {
    if (!key) continue;
    let list = groups.get(key);
    if (!list) {
      list = [];
      groups.set(key, list);
    }
    list.push(page);
  }

  const emitted = new Set<string>();
  const rows: PageRow[] = [];
  let collapsedCount = 0;

  for (const { page: p, prefix, key } of pageMeta) {
    const members = key ? groups.get(key) : undefined;
    if (!key || !prefix || !members || members.length < COLLAPSE_THRESHOLD) {
      rows.push({
        displayPath: p.path,
        scoreText: String(p.score),
        status: p.status,
        notScored: !!p.notScored,
      });
      continue;
    }
    if (emitted.has(key)) continue;
    emitted.add(key);
    collapsedCount += members.length;

    const scores = members.map((m) => m.score);
    const min = Math.min(...scores);
    const max = Math.max(...scores);
    const scoreText = min === max ? String(min) : `${min}-${max}`;
    const topCodes = [
      ...new Set(
        sortWarnings(p.warnings)
          .filter((w) => w.severity !== "info")
          .map((w) => w.code),
      ),
    ];
    const note =
      p.status === "pass" || topCodes.length === 0
        ? undefined
        : topCodes.slice(0, 2).join(", ") + (topCodes.length > 2 ? ` +${topCodes.length - 2}` : "");
    rows.push({
      displayPath: `${prefix}* (${members.length} pages)`,
      scoreText,
      status: p.status,
      note,
    });
  }

  return { rows, collapsedCount };
}

/** Directory prefix for grouping sibling routes (e.g. "/compare/a.html" -> "/compare/"), or null for root pages. */
function pathPrefix(pagePath: string): string | null {
  try {
    if (/^https?:\/\//i.test(pagePath)) {
      const u = new URL(pagePath);
      const segments = u.pathname.split("/").filter(Boolean);
      if (segments.length < 2) return null;
      return `${u.origin}/${segments.slice(0, -1).join("/")}/`;
    }
  } catch {
    return null;
  }
  const segments = pagePath.split("/").filter(Boolean);
  if (segments.length < 2) return null;
  return `/${segments.slice(0, -1).join("/")}/`;
}

/** Say when --max-pages stopped a sitemap audit before every listed URL was fetched. */
function sitemapCutShort(report: AuditReport): string | null {
  const listed = report.summary.sitemapUrls;
  if (report.target.type !== "sitemap" || listed === undefined) return null;
  const skipped = report.skipped ?? [];
  const ignored = skipped.filter((s) => s.reason === "ignored").length;
  const fetched = report.pages.length + skipped.length - ignored;
  const partial = !!report.summary.sitemapUrlsPartial;
  // An unreachable child sitemap makes the count a minimum but is not something --max-pages fixes.
  if (fetched + ignored >= listed) return null;
  const fmt = (n: number) => n.toLocaleString("en-US");
  return `Audited ${fmt(fetched)} of ${partial ? "at least " : ""}${fmt(listed)} sitemap URLs (raise --max-pages to scan more).`;
}

/** The search and AI verdict, shown under the score. The reason is in the sentence above both. */
function accessLine(report: AuditReport): string[] {
  const access = report.summary.searchAccess;
  if (!access) return [];
  const paint = { open: ansi.green, partial: ansi.yellow, blocked: ansi.red, unknown: ansi.dim }[access.status];
  return [`Search and AI: ${paint(SEARCH_ACCESS_LABELS[access.status])}`];
}

/** Gold, or what is left to fix for it. Only shown at 100 points. */
function goldLine(report: AuditReport): string[] {
  const gold = report.summary.gold;
  if (!gold) return [];
  return [gold.earned ? `Gold: ${ansi.green("Earned")}` : `Gold: ${ansi.dim("Not yet.")} Still to fix: ${joinWords(goldGaps(gold))}`];
}

/** Say when the score covers only part of the checks, e.g. images skipped under --offline. */
function coverageNote(coverage: number): string {
  return coverage < 100 ? ansi.dim(` · ${coverage}% of checks ran`) : "";
}

/** Search and AI discoverability: what crawlers can reach, plus site-level issues. */
function renderDiscoverability(d: Discoverability): string {
  const yes = (ok: boolean, label: string) => (ok ? ansi.green(`✓ ${label}`) : ansi.yellow(`✕ ${label}`));
  const blockedSearch = d.robotsTxt.blocked.filter((c) => c.purpose === "search");
  const lines = [
    "",
    ansi.bold("Discoverability (search and AI):"),
    `  ${yes(d.robotsTxt.found, d.robotsTxt.unreadable ? "robots.txt (could not be read)" : "robots.txt")}   ${yes(d.sitemap.found, "sitemap")}   ${yes(d.llmsTxt.found, "llms.txt")}${d.robotsTxt.unreadable ? "" : `   ${yes(blockedSearch.length === 0, "search and AI crawlers allowed")}`}`,
  ];
  for (const w of sortWarnings(d.warnings)) {
    lines.push(`  ${severityBullet(w)} ${w.message}`);
    if (w.hint && w.severity !== "info") lines.push(ansi.dim(`      ${w.hint}`));
  }
  return lines.join("\n") + "\n";
}
