import fsp from "node:fs/promises";
import path from "node:path";
import { evaluateBaseline, type BaselineResult } from "../audit/compare.js";
import { NoHtmlFilesError } from "../audit/folder.js";
import { audit } from "../audit/index.js";
import { loadConfig, type LoadedConfig } from "../config/load.js";
import { renderPreviewHtml } from "../render/preview-html.js";
import { renderTerminal } from "../render/terminal.js";
import type { AuditReport, ConfigOverride, PlatformConfig } from "../types.js";

export type ShipcardPluginOptions = {
  /** Set false to disable auditing (e.g. `enabled: Boolean(process.env.CI)`). Default: true. */
  enabled?: boolean;
  /** Path to shipcard.config.json, or `false` to disable auto-loading config. */
  config?: string | false;
  /** Production site origin (overrides Astro `site` and config `siteUrl`). */
  siteUrl?: string;
  /** Check local files only without fetching remote images. Default: true. */
  offline?: boolean;
  /** Enable or disable image validation. Default: true. */
  validateImages?: boolean;
  /** Enable or disable robots.txt, sitemap, llms.txt, meta robots, and JSON-LD checks. Default: true. */
  discovery?: boolean;
  /** Glob patterns of logical paths or basenames to skip. */
  ignore?: string[];
  /** Include meta-refresh redirect stub pages. Default: false. */
  includeRedirects?: boolean;
  /** Cap the number of pages scanned. */
  maxPages?: number;
  /** Maximum pages audited in parallel. */
  concurrency?: number;
  /** Platform filtering and priority rules. */
  platforms?: PlatformConfig;
  /** Per-path warning suppression rules. */
  overrides?: ConfigOverride[];
  /** Fail the build if any scored page hits `"warn"` or `"fail"`. Set `false` to disable config `failOn`. */
  failOn?: "warn" | "fail" | false;
  /** Fail the build if the overall mean score is below this number (0-100). */
  failBelow?: number;
  /** Path to a saved baseline JSON report; fail the build only on regressions. */
  baseline?: string;
  /** Hide passing pages from terminal output. Default: true. */
  failuresOnly?: boolean;
  /** Write an HTML preview file after build (`true` writes `shipcard-preview.html`). */
  preview?: string | boolean;
  /** Inline local images as data URIs when writing `preview`. */
  embed?: boolean;
  /** Suppress terminal output (useful with `onReport`). Default: false. */
  silent?: boolean;
  /** Optional callback receiving the full audit report and gate outcome. */
  onReport?: (report: AuditReport, outcome: PluginAuditOutcome) => void | Promise<void>;
};

export type PluginAuditOutcome = {
  report: AuditReport;
  baseline: BaselineResult | null;
  gateFailure: string | null;
  previewPath: string | null;
};

export class ShipcardGateError extends Error {
  declare readonly report: AuditReport;
  readonly reason: string;
  declare readonly baseline: BaselineResult | null;
  constructor(reason: string, report: AuditReport, baseline: BaselineResult | null = null) {
    super(`shipcard: ${reason}`);
    this.name = "ShipcardGateError";
    this.reason = reason;
    // Node prints every enumerable property of an uncaught error, and a report is thousands of lines.
    Object.defineProperty(this, "report", { value: report, enumerable: false });
    Object.defineProperty(this, "baseline", { value: baseline, enumerable: false });
  }
}

export type PluginRunContext = {
  /** Fallback site URL inferred from the build tool (e.g. Astro's `config.site`). */
  fallbackSiteUrl?: string;
  /** Optional logger sink (defaults to process.stdout / console). */
  log?: (text: string) => void;
  /** Skip cleanly instead of throwing when outDir contains no HTML (e.g. pure-SSR or asset builds). */
  ignoreNoHtml?: boolean;
  /** Called with the reason when `ignoreNoHtml` skipped the audit. */
  onNoHtml?: (message: string) => void;
};

/**
 * Shared post-build audit runner used by the Astro integration, the Vite plugin and the Next.js helper.
 * Loads `shipcard.config.json` (unless disabled), audits `outDir`, prints the
 * summary, writes optional HTML previews, and throws `ShipcardGateError` when a gate fails.
 */
export async function runPluginAudit(
  outDir: string,
  projectRoot: string,
  options: ShipcardPluginOptions = {},
  context: PluginRunContext = {},
): Promise<PluginAuditOutcome | null> {
  if (options.enabled === false) return null;

  let loaded: LoadedConfig | null = null;
  if (options.config !== false) {
    loaded = await loadConfig({
      cwd: projectRoot,
      configPath: typeof options.config === "string" ? options.config : undefined,
    });
  }
  const cfg = loaded?.config;
  const cfgDir = loaded?.dir ?? projectRoot;

  const siteUrl = options.siteUrl ?? cfg?.siteUrl ?? context.fallbackSiteUrl;
  const offline = options.offline ?? cfg?.offline ?? true;
  const validateImages = options.validateImages ?? cfg?.images ?? true;
  const discovery = options.discovery ?? cfg?.discovery ?? true;
  const ignore = options.ignore ?? cfg?.ignore;
  const includeRedirects = options.includeRedirects ?? cfg?.includeRedirects ?? false;
  const maxPages = options.maxPages ?? cfg?.maxPages;
  const concurrency = options.concurrency ?? cfg?.concurrency;
  const platforms = options.platforms ?? cfg?.platforms;
  const overrides = options.overrides ?? cfg?.overrides;
  const failuresOnly = options.failuresOnly ?? cfg?.failuresOnly ?? true;
  const failOn = options.failOn === false ? undefined : (options.failOn ?? cfg?.failOn);
  const failBelow = options.failBelow ?? cfg?.failBelow;
  const baselinePath = options.baseline
    ? path.resolve(projectRoot, options.baseline)
    : cfg?.baseline
      ? path.resolve(cfgDir, cfg.baseline)
      : undefined;

  let report: AuditReport;
  try {
    report = await audit(outDir, {
      offline,
      siteUrl,
      validateImages,
      discovery,
      ignore,
      includeRedirects,
      maxPages,
      concurrency,
      platforms,
      overrides,
    });
  } catch (err) {
    if (context.ignoreNoHtml && err instanceof NoHtmlFilesError) {
      context.onNoHtml?.(err.message);
      return null;
    }
    throw err;
  }

  let baseline: BaselineResult | null = null;
  if (baselinePath) {
    const prevRaw = await fsp.readFile(baselinePath, "utf8");
    baseline = evaluateBaseline(JSON.parse(prevRaw), report);
  }

  let previewPath: string | null = null;
  if (options.preview) {
    const file = typeof options.preview === "string" ? options.preview : "shipcard-preview.html";
    previewPath = path.resolve(projectRoot, file);
    await fsp.mkdir(path.dirname(previewPath), { recursive: true });
    await fsp.writeFile(
      previewPath,
      renderPreviewHtml(report, { embedLocalImages: !!options.embed, siteUrl }),
      "utf8",
    );
  }

  const gateFailure = evaluatePluginGates(report, { failOn, failBelow, baseline });
  const outcome: PluginAuditOutcome = { report, baseline, gateFailure, previewPath };

  if (!options.silent) {
    const write = context.log ?? ((text: string) => process.stdout.write(text));
    const rendered = renderTerminal(report, { failuresOnly, siteUrl });
    const suffix = previewPath ? `Preview written to ${path.relative(projectRoot, previewPath)}\n` : "";
    write(rendered + suffix);
  }

  if (options.onReport) {
    await options.onReport(report, outcome);
  }

  if (gateFailure) {
    throw new ShipcardGateError(gateFailure, report, baseline);
  }

  return outcome;
}

function evaluatePluginGates(
  report: AuditReport,
  gates: { failOn?: "warn" | "fail"; failBelow?: number; baseline: BaselineResult | null },
): string | null {
  if (gates.baseline && !gates.baseline.passed) {
    return `baseline check failed (${gates.baseline.reasons.join(", ")}).`;
  }
  if (gates.failBelow !== undefined && report.summary.score < gates.failBelow) {
    return `score ${report.summary.score} is below failBelow ${gates.failBelow}.`;
  }
  if (gates.failOn === "fail" && report.summary.failed > 0) {
    return `${report.summary.failed} page(s) failed (failOn: "fail").`;
  }
  if (gates.failOn === "warn" && (report.summary.failed > 0 || report.summary.warnings > 0)) {
    return `${report.summary.failed} failed, ${report.summary.warnings} warning (failOn: "warn").`;
  }
  return null;
}
