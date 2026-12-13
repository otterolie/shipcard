export { extractMeta, extractMetaWithStats, type MetaExtraction } from "./meta/extract.js";
export {
  scorePage,
  statusFromScore,
  pageStatus,
  hasDuplicateCoreTags,
  findDuplicateCoreTags,
  type ScoreOptions,
} from "./scoring/score.js";
export { isValidTwitterCard } from "./meta/twitter-card.js";
export { validateImage } from "./image/validate.js";
export { auditHtml } from "./audit/html.js";
export { auditUrl } from "./audit/url.js";
export { auditFolder, NoHtmlFilesError } from "./audit/folder.js";
export { auditSitemap, parseSitemapXml } from "./audit/sitemap.js";
export { describeFetchError, NotHtmlError } from "./util/http.js";
export { renderTerminal, type RenderTerminalOptions } from "./render/terminal.js";
export { summarize } from "./audit/summarize.js";
export { platformPreviews } from "./platforms/preview.js";
export { renderPreviewHtml } from "./render/preview-html.js";
export {
  SCHEMA_VERSION,
  toBriefReport,
  toJsonReport,
  type BriefIssue,
  type BriefPage,
  type BriefReport,
  type ImageSpec,
  type JsonAction,
  type JsonPage,
  type JsonReport,
  type JsonReportOptions,
} from "./render/json.js";
export {
  compareReports,
  evaluateBaseline,
  renderBaselineSummary,
  renderDiffSummary,
  type BaselineResult,
  type IssueKey,
  type PageDelta,
  type ReportDiff,
} from "./audit/compare.js";
export {
  renderGithubAnnotations,
  renderPrComment,
  renderSarif,
  type CiRenderOptions,
  type PrCommentOptions,
  type SarifLog,
} from "./render/ci.js";
export {
  detectFramework,
  inferSiteUrlFromProject,
  ogImageHint,
  sourceFilesForPage,
} from "./frameworks/detect.js";
export { fixBundle, fixesForPage } from "./fixes/suggest.js";
export { applyFixes } from "./fixes/apply.js";
export {
  fixSite,
  unifiedDiff,
  type FixPageOutcome,
  type FixSiteOptions,
  type FixSiteResult,
} from "./fixes/run.js";
export type { Fix, FixCategory } from "./fixes/types.js";
export {
  CONFIG_FILENAME,
  ConfigError,
  loadConfig,
  validateConfig,
  type ConfigFormat,
  type LoadedConfig,
  type ShipcardConfig,
} from "./config/load.js";
export { checkPageSignals, checkSite, discoverSite, llmsTxtProblems } from "./discovery/index.js";
export { CRAWLERS, type Crawler, type CrawlerPurpose } from "./discovery/crawlers.js";
export { isAllowed, parseRobotsTxt, type RobotsTxt } from "./discovery/robots.js";
export { CODES, issue, type CodeInfo, type WarningCode } from "./codes.js";
export { initAgentSetup, type InitAction, type InitOptions, type InitResult } from "./cli/init.js";
export {
  handleMcpMessage,
  MCP_TOOLS,
  runMcpServer,
  type JsonRpcRequest,
  type JsonRpcResponse,
} from "./mcp/server.js";
export { VERSION as version } from "./version.js";
export type {
  AuditOptions,
  AuditReport,
  BlockedCrawler,
  CardLayout,
  CheckResult,
  CheckStatus,
  ConfigOverride,
  Discoverability,
  FrameworkId,
  FrameworkInfo,
  ImageAudit,
  PageReport,
  PageSignalSummary,
  PageStatus,
  Platform,
  PlatformConfig,
  PlatformField,
  PlatformImage,
  PlatformPreview,
  Severity,
  SiteWarning,
  SkippedPage,
  SocialMeta,
  TargetType,
  Warning,
} from "./types.js";

import fs from "node:fs/promises";
import path from "node:path";
import { auditHtml } from "./audit/html.js";
import { auditUrl } from "./audit/url.js";
import { auditFolder } from "./audit/folder.js";
import { auditSitemap } from "./audit/sitemap.js";
import { buildReport } from "./audit/report.js";
import { summarize } from "./audit/summarize.js";
import { discoverSite } from "./discovery/index.js";
import { detectFramework, inferSiteUrlFromProject } from "./frameworks/detect.js";
import { pageStatus } from "./scoring/score.js";
import { isIgnoredPath } from "./util/glob.js";
import { isHttpUrl, isSitemapUrl } from "./util/url.js";
import { VERSION } from "./version.js";
import type { AuditOptions, AuditReport } from "./types.js";

/** Audit a URL, XML sitemap, folder, single .html file, or "-" for stdin. */
export async function audit(target: string, options: AuditOptions = {}): Promise<AuditReport> {
  const report = await auditTarget(target, options);
  if (options.discovery !== false) {
    const discoverability = await discoverSite(report, {
      timeoutMs: options.timeoutMs,
      offline: options.offline,
      fetchImpl: options.fetchImpl,
    });
    if (discoverability) report.discoverability = discoverability;
  }
  applyAuditPolicies(report, options);
  return report;
}

/** Apply config-driven platform filters, Pinterest opt-in, and per-path warning overrides. */
function applyAuditPolicies(report: AuditReport, options: AuditOptions): void {
  const skipSet = options.platforms?.skip?.length ? new Set(options.platforms.skip) : null;
  const requirePinterest = !!options.platforms?.require?.includes("pinterest");
  const overrides = options.overrides?.length ? options.overrides : null;

  if (!skipSet && !requirePinterest && !overrides) return;

  let statusChanged = false;
  for (const page of report.pages) {
    if (requirePinterest) {
      for (const p of page.platforms) {
        if (p.platform !== "pinterest") continue;
        p.warnings = p.warnings.map((w) =>
          w.code === "pinterest-image-not-vertical" ? { ...w, severity: "warning" } : w,
        );
      }
    }

    if (skipSet) {
      page.platforms = page.platforms.filter((p) => !skipSet.has(p.platform));
    }

    if (overrides) {
      const suppressed = new Set<string>();
      for (const rule of overrides) {
        if (rule.suppress?.length && isIgnoredPath(page.path, rule.files)) {
          for (const code of rule.suppress) suppressed.add(code);
        }
      }
      if (suppressed.size > 0) {
        page.warnings = page.warnings.filter((w) => !suppressed.has(w.code));
        for (const p of page.platforms) {
          p.warnings = p.warnings.filter((w) => !suppressed.has(w.code));
        }
        const nextStatus = pageStatus(page.score, page.warnings);
        if (nextStatus !== page.status) {
          page.status = nextStatus;
          statusChanged = true;
        }
      }
    }
  }

  if (statusChanged) {
    const next = summarize(report.pages);
    if (report.summary.skipped !== undefined) next.skipped = report.summary.skipped;
    if (report.summary.sitemapUrls !== undefined) next.sitemapUrls = report.summary.sitemapUrls;
    if (report.summary.sitemapUrlsPartial) next.sitemapUrlsPartial = true;
    report.summary = next;
  }
}

async function auditTarget(target: string, options: AuditOptions): Promise<AuditReport> {
  const version = options.version ?? VERSION;

  if (isHttpUrl(target)) {
    if (options.sitemap || isSitemapUrl(target)) {
      return auditSitemap(target, { ...options, version });
    }
    return auditUrl(target, { ...options, version });
  }

  if (target === "-") {
    const chunks: Buffer[] = [];
    for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
    const html = Buffer.concat(chunks).toString("utf8") || "<html><head></head><body></body></html>";
    const page = await auditHtml(html, {
      source: "<stdin>",
      path: "/stdin.html",
      siteUrl: options.siteUrl,
      validateImages: options.validateImages,
      discovery: options.discovery,
      timeoutMs: options.timeoutMs,
      offline: options.offline,
      fetchImpl: options.fetchImpl,
    });
    return buildReport([page], { version, type: "stdin", input: "-" });
  }

  const abs = path.resolve(target);
  const stat = await fs.stat(abs).catch(() => null);
  if (!stat) {
    throw new Error(`Target not found: ${target}`);
  }

  if (stat.isFile() && /\.(html|htm)$/i.test(abs)) {
    const html = await fs.readFile(abs, "utf8");
    const page = await auditHtml(html, {
      source: target,
      path: "/" + path.basename(abs),
      sourceFile: abs,
      baseDir: path.dirname(abs),
      siteUrl: options.siteUrl,
      validateImages: options.validateImages,
      discovery: options.discovery,
      timeoutMs: options.timeoutMs,
      offline: options.offline,
      fetchImpl: options.fetchImpl,
    });
    return buildReport([page], { version, type: "file", input: target });
  }

  if (stat.isDirectory()) {
    const [framework, inferredSiteUrl] = await Promise.all([
      detectFramework(abs),
      options.siteUrl ? Promise.resolve(null) : inferSiteUrlFromProject(abs),
    ]);
    const report = await auditFolder(abs, {
      ...options,
      siteUrl: options.siteUrl ?? inferredSiteUrl ?? undefined,
      version,
    });
    if (framework) report.framework = framework;
    return report;
  }

  throw new Error(`Target is not a directory or .html file: ${target}`);
}
