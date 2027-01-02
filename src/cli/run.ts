import fsp from "node:fs/promises";
import path from "node:path";
import {
  compareReports,
  evaluateBaseline,
  renderBaselineSummary,
  renderDiffSummary,
  type BaselineResult,
} from "../audit/compare.js";
import { NoHtmlFilesError } from "../audit/folder.js";
import { audit } from "../audit/index.js";
import * as ansi from "../render/ansi.js";
import { renderGithubAnnotations, renderPrComment, renderSarif } from "../render/ci.js";
import { toBriefReport, toJsonReport } from "../render/json.js";
import { renderPreviewHtml } from "../render/preview-html.js";
import { renderTerminal } from "../render/terminal.js";
import type { AuditReport, OutputFormat } from "../types.js";
import { describeFetchError, errorMessage, NotHtmlError } from "../util/http.js";
import { VERSION } from "../version.js";
import { DEFAULT_BASELINE_PATH, resolveOutputFormat, type CliOptions } from "./args.js";
import { emitError, EXIT_ERROR, EXIT_GATE_FAILED, EXIT_OK } from "./io.js";

export async function runOnce(
  target: string,
  opts: CliOptions,
): Promise<{ code: number; report?: AuditReport }> {
  const format = resolveOutputFormat(opts);
  const isJsonFormat = format === "json" || format === "brief";
  const isTerminal = format === "terminal";
  const wantsJsonError = opts.json || isJsonFormat || format === "sarif";

  let report: AuditReport;
  try {
    report = await audit([target, ...opts.moreUrls], {
      version: VERSION,
      timeoutMs: opts.timeout,
      validateImages: opts.images ?? true,
      discovery: opts.discovery ?? true,
      offline: opts.offline,
      ignore: opts.ignore.length > 0 ? opts.ignore : undefined,
      includeRedirects: opts.includeRedirects,
      sitemap: opts.sitemap,
      maxPages: opts.maxPages,
      concurrency: opts.concurrency,
      siteUrl: opts.siteUrl,
      as: opts.as,
      platforms: opts.platforms,
      overrides: opts.overrides,
    });
  } catch (err) {
    if (err instanceof NoHtmlFilesError) {
      emitError(
        wantsJsonError,
        "no-html-files",
        err.message,
        "Pass a built site folder such as ./dist, ./out, ./build, or ./public.",
      );
      return { code: EXIT_ERROR };
    }
    if (err instanceof NotHtmlError) {
      emitError(wantsJsonError, "not-html", err.message);
      return { code: EXIT_ERROR };
    }
    const msg = describeFetchError(err);
    const code = msg.startsWith("Target not found") ? "target-not-found" : "audit-failed";
    const hint =
      code === "target-not-found"
        ? "Pass a URL, a folder (./dist), a .html file, or - for stdin."
        : undefined;
    emitError(wantsJsonError, code, msg, hint);
    return { code: EXIT_ERROR };
  }

  let diff: ReturnType<typeof compareReports> | null = null;
  if (opts.compare) {
    try {
      const prevRaw = await fsp.readFile(path.resolve(opts.compare), "utf8");
      diff = compareReports(JSON.parse(prevRaw), report);
    } catch (err) {
      emitError(
        wantsJsonError,
        "bad-flag",
        `Could not read --compare report "${opts.compare}": ${errorMessage(err)}`,
      );
      return { code: EXIT_ERROR };
    }
  }

  const baselineFile = opts.baseline ?? (opts.updateBaseline ? DEFAULT_BASELINE_PATH : undefined);
  let baselineResult: BaselineResult | null = null;
  let baselineUpdated = false;
  if (opts.updateBaseline && baselineFile) {
    try {
      const snapshot = toBriefReport(report, { siteUrl: opts.siteUrl });
      const dest = path.resolve(baselineFile);
      await fsp.mkdir(path.dirname(dest), { recursive: true });
      await fsp.writeFile(dest, JSON.stringify(snapshot, null, 2) + "\n", "utf8");
      baselineUpdated = true;
    } catch (err) {
      emitError(
        wantsJsonError,
        "write-failed",
        `Could not write baseline "${baselineFile}": ${errorMessage(err)}`,
      );
      return { code: EXIT_ERROR };
    }
  } else if (baselineFile) {
    try {
      const prevRaw = await fsp.readFile(path.resolve(baselineFile), "utf8");
      baselineResult = evaluateBaseline(JSON.parse(prevRaw), report);
      if (!diff) diff = baselineResult.diff;
    } catch (err) {
      emitError(
        wantsJsonError,
        "bad-flag",
        `Could not read --baseline report "${baselineFile}": ${errorMessage(err)}`,
        `Run with --update-baseline to create ${baselineFile}.`,
      );
      return { code: EXIT_ERROR };
    }
  }

  const baselinePayload =
    baselineResult && baselineFile
      ? { file: baselineFile, passed: baselineResult.passed, reasons: baselineResult.reasons }
      : baselineUpdated && baselineFile
        ? { file: baselineFile, updated: true }
        : undefined;

  const renderFor = (targetFormat: OutputFormat, color: boolean): string => {
    if (targetFormat === "json" || targetFormat === "brief") {
      const jsonPayload =
        targetFormat === "brief"
          ? toBriefReport(report, { failuresOnly: opts.failuresOnly, siteUrl: opts.siteUrl })
          : toJsonReport(report, { failuresOnly: opts.failuresOnly, siteUrl: opts.siteUrl });
      const extras: Record<string, unknown> = {};
      if (diff) extras.diff = diff;
      if (baselinePayload) extras.baseline = baselinePayload;
      return JSON.stringify({ ...jsonPayload, ...extras }, null, 2) + "\n";
    }
    if (targetFormat === "sarif") {
      return JSON.stringify(renderSarif(report), null, 2) + "\n";
    }
    if (targetFormat === "github") {
      return renderGithubAnnotations(report);
    }
    if (targetFormat === "markdown") {
      return renderPrComment(report, {
        diff: diff ?? undefined,
        baseline: baselineResult ?? undefined,
        siteUrl: opts.siteUrl,
      });
    }
    const updatedLine = baselineUpdated && baselineFile ? `\nBaseline updated: ${baselineFile}\n` : "";
    const suffix = color
      ? (baselineResult
          ? "\n" +
            (baselineResult.passed ? ansi.green("Baseline:") : ansi.red("Baseline:")) +
            "\n" +
            renderBaselineSummary(baselineResult)
          : diff
            ? "\n" + ansi.bold("Comparison:") + "\n" + renderDiffSummary(diff)
            : "") + (updatedLine ? `\n${ansi.dim(updatedLine.trim())}\n` : "")
      : (baselineResult
          ? "\nBaseline:\n" + renderBaselineSummary(baselineResult)
          : diff
            ? "\nComparison:\n" + renderDiffSummary(diff)
            : "") + updatedLine;

    return (
      renderTerminal(report, {
        color,
        failuresOnly: opts.failuresOnly,
        verbose: opts.verbose,
        siteUrl: opts.siteUrl,
      }) + suffix
    );
  };

  const renderedOutput = renderFor(format, true);
  const plainOutputForFile = renderFor(format, false);

  if (opts.output) {
    try {
      const outPath = path.resolve(opts.output);
      await fsp.mkdir(path.dirname(outPath), { recursive: true });
      await fsp.writeFile(outPath, plainOutputForFile, "utf8");
      if (isJsonFormat) {
        const compact: Record<string, unknown> = {
          tool: "shipcard",
          version: VERSION,
          output: opts.output,
          summary: report.summary,
        };
        if (baselinePayload) compact.baseline = baselinePayload;
        process.stdout.write(JSON.stringify(compact) + "\n");
      } else {
        process.stdout.write(
          ansi.dim(
            `Report written to ${opts.output} (score ${report.summary.score}/100: ${report.summary.passed} pass, ${report.summary.warnings} warn, ${report.summary.failed} fail)\n`,
          ),
        );
      }
    } catch (err) {
      emitError(wantsJsonError, "write-failed", `Could not write --output: ${errorMessage(err)}`);
      return { code: EXIT_ERROR };
    }
  } else {
    process.stdout.write(renderedOutput);
  }

  for (const extra of opts.write ?? []) {
    try {
      const outPath = path.resolve(extra.file);
      await fsp.mkdir(path.dirname(outPath), { recursive: true });
      await fsp.writeFile(outPath, renderFor(extra.format, false), "utf8");
    } catch (err) {
      emitError(
        wantsJsonError,
        "write-failed",
        `Could not write --write ${extra.format}:${extra.file}: ${errorMessage(err)}`,
      );
      return { code: EXIT_ERROR };
    }
  }

  if (opts.preview) {
    try {
      const previewPath = path.resolve(opts.preview);
      await fsp.mkdir(path.dirname(previewPath), { recursive: true });
      await fsp.writeFile(
        previewPath,
        renderPreviewHtml(report, { embedLocalImages: opts.embed, siteUrl: opts.siteUrl }),
        "utf8",
      );
      if (isTerminal) {
        process.stdout.write(ansi.dim(`\nPreview written to ${opts.preview}\n`));
      }
    } catch (err) {
      emitError(wantsJsonError, "write-failed", `Could not write preview: ${errorMessage(err)}`);
      return { code: EXIT_ERROR };
    }
  }

  const gateFailure = checkGates(report, opts, baselineResult);
  if (gateFailure) {
    if (isTerminal) {
      process.stdout.write(ansi.red(`\nFailed: ${gateFailure}\n`));
    }
    return { code: EXIT_GATE_FAILED, report };
  }

  return { code: EXIT_OK, report };
}

function checkGates(
  report: AuditReport,
  opts: CliOptions,
  baselineResult: BaselineResult | null,
): string | null {
  if (baselineResult && !baselineResult.passed) {
    return `baseline check failed (${baselineResult.reasons.join(", ")}).`;
  }
  if (opts.failBelow !== undefined && report.summary.score < opts.failBelow) {
    return `score ${report.summary.score} is below --fail-below ${opts.failBelow}.`;
  }
  if (opts.failOn === "fail" && report.summary.failed > 0) {
    return `${report.summary.failed} page(s) failed (--fail-on fail).`;
  }
  if (opts.failOn === "warn" && (report.summary.failed > 0 || report.summary.warnings > 0)) {
    return `${report.summary.failed} failed, ${report.summary.warnings} warning (--fail-on warn).`;
  }
  return null;
}
