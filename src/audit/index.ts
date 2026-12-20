import fs from "node:fs/promises";
import path from "node:path";
import { auditHtml } from "./html.js";
import { auditUrl } from "./url.js";
import { auditFolder } from "./folder.js";
import { auditSitemap } from "./sitemap.js";
import { buildReport } from "./report.js";
import { summarize } from "./summarize.js";
import { discoverSite, pageUrlPath } from "../discovery/index.js";
import { detectFramework, inferSiteUrlFromProject } from "../frameworks/detect.js";
import { pageStatus } from "../scoring/score.js";
import { isIgnoredPath } from "../util/glob.js";
import { resolveUserAgent } from "../util/bots.js";
import { isHttpUrl, isSitemapUrl } from "../util/url.js";
import { VERSION } from "../version.js";
import type { AuditOptions, AuditReport } from "../types.js";

/** Audit a URL, XML sitemap, folder, single .html file, or "-" for stdin. */
export async function audit(target: string, options: AuditOptions = {}): Promise<AuditReport> {
  const report = await auditTarget(target, options);
  if (options.discovery !== false) {
    const userAgent = options.as
      ? resolveUserAgent(options.as, options.version ?? VERSION).userAgent
      : undefined;
    const discoverability = await discoverSite(report, {
      timeoutMs: options.timeoutMs,
      offline: options.offline,
      fetchImpl: options.fetchImpl,
      userAgent,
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
      const normalizedPath = pageUrlPath(page.path);
      for (const rule of overrides) {
        if (
          rule.suppress?.length &&
          (isIgnoredPath(page.path, rule.files) || isIgnoredPath(normalizedPath, rule.files))
        ) {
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
      as: options.as,
      version,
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
      as: options.as,
      version,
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
