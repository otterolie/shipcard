import fs from "node:fs/promises";
import path from "node:path";
import { auditHtml } from "./html.js";
import { auditUrl } from "./url.js";
import { auditFolder } from "./folder.js";
import { auditSitemap, auditUrls } from "./sitemap.js";
import { buildReport } from "./report.js";
import { goldStatus } from "./gold.js";
import { summarize } from "./summarize.js";
import { verdict } from "./verdict.js";
import { discoverSite, pageUrlPath } from "../discovery/index.js";
import { detectFramework, inferSiteUrlFromProject } from "../frameworks/detect.js";
import { pageStatus } from "../scoring/score.js";
import { suppressedCodes } from "../util/overrides.js";
import { resolveUserAgent } from "../util/bots.js";
import { isHttpUrl, isSitemapUrl } from "../util/url.js";
import { VERSION } from "../version.js";
import type { AuditOptions, AuditReport } from "../types.js";

/** Audit a URL, several URLs of one site, an XML sitemap, a folder, a single .html file, or "-" for stdin. */
export async function audit(target: string | string[], options: AuditOptions = {}): Promise<AuditReport> {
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
      siteUrl: options.siteUrl,
      overrides: options.overrides,
    });
    if (discoverability) report.discoverability = discoverability;
  }
  // Before the config hides any warning, so ignoring a problem never earns Gold.
  const gold = goldStatus(report);
  if (gold) report.summary.gold = gold;
  applyAuditPolicies(report, options);
  report.summary.verdict = verdict(report);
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
      const suppressed = suppressedCodes([page.path, pageUrlPath(page.path)], overrides);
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
    report.summary = { ...report.summary, ...summarize(report.pages) };
  }
}

async function auditTarget(target: string | string[], options: AuditOptions): Promise<AuditReport> {
  const version = options.version ?? VERSION;

  if (Array.isArray(target)) {
    if (target.length === 0) throw new Error("No targets to audit.");
    if (target.length === 1) return auditTarget(target[0], options);
    const other = target.find((t) => !isHttpUrl(t) || isSitemapUrl(t));
    if (other) throw new Error(`Several targets must all be page URLs, and "${other}" is not one.`);
    return auditUrls(target, { ...options, version });
  }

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
