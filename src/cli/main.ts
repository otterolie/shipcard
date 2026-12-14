#!/usr/bin/env node
import fs from "node:fs";
import fsp from "node:fs/promises";
import net from "node:net";
import path from "node:path";
import { parseArgs } from "node:util";
import * as ansi from "../render/ansi.js";
import { toBriefReport, toJsonReport } from "../render/json.js";
import {
  audit,
  CODES,
  compareReports,
  ConfigError,
  describeFetchError,
  evaluateBaseline,
  fixSite,
  initAgentSetup,
  loadConfig,
  NoHtmlFilesError,
  NotHtmlError,
  renderBaselineSummary,
  renderDiffSummary,
  renderGithubAnnotations,
  renderPrComment,
  renderPreviewHtml,
  renderSarif,
  renderTerminal,
  runMcpServer,
  validateImage,
  version as VERSION,
  type AuditReport,
  type BaselineResult,
  type ConfigOverride,
  type PlatformConfig,
  type ShipcardConfig,
  type WarningCode,
} from "../index.js";
import {
  MAX_IMAGE_BYTES,
  RECOMMENDED_IMAGE_HEIGHT,
  RECOMMENDED_IMAGE_WIDTH,
} from "../limits.js";
import { formatBytes } from "../util/text.js";
import { isHttpUrl } from "../util/url.js";

const DEFAULT_PREVIEW_PATH = "shipcard-preview.html";
const DEFAULT_BASELINE_PATH = "shipcard-baseline.json";

type OutputFormat = "terminal" | "json" | "brief" | "sarif" | "github" | "markdown";
const OUTPUT_FORMATS = new Set<OutputFormat>(["terminal", "json", "brief", "sarif", "github", "markdown"]);

/** Exit codes: 1 means the site failed a --fail-below/--fail-on gate, 2 means shipcard could not run. */
const EXIT_OK = 0;
const EXIT_GATE_FAILED = 1;
const EXIT_ERROR = 2;
const VALUE_FLAGS = new Set([
  "--fail-below",
  "--fail-on",
  "--timeout",
  "--output",
  "--ignore",
  "--max-pages",
  "--concurrency",
  "--site-url",
  "--compare",
  "--baseline",
  "--format",
  "--config",
]);

type CliOptions = {
  targetExplicit: boolean;
  json: boolean;
  brief: boolean;
  format?: string;
  config?: string;
  printConfig: boolean;
  failBelow?: string;
  failOn?: string;
  timeout?: string;
  noImages: boolean;
  noDiscovery: boolean;
  images: boolean;
  discovery: boolean;
  offline: boolean;
  preview?: string;
  output?: string;
  watch: boolean;
  embed: boolean;
  ignore: string[];
  includeRedirects: boolean;
  failuresOnly: boolean;
  verbose: boolean;
  sitemap: boolean;
  maxPages?: string;
  concurrency?: string;
  siteUrl?: string;
  compare?: string;
  baseline?: string;
  updateBaseline: boolean;
  platforms?: PlatformConfig;
  overrides?: ConfigOverride[];
};

const HELP = `shipcard ${VERSION}

Check social preview tags, and whether search engines and AI tools can find your site, before you ship.

Usage:
  shipcard [target] [options]
  shipcard fix [target] [--dry-run] [--json] splice safe tag fixes into static HTML files
  shipcard mcp                               start stdio MCP server for AI agents
  shipcard init [dir] [options]              set up .mcp.json, agent skill, and AGENTS.md
  shipcard explain [code] [--json]           explain a warning code (or list all codes)
  shipcard check-image <path|url> [--json]   validate a single og:image asset

  target  URL, sitemap.xml URL, build folder, .html file, or - for stdin (default: .)

Options:
  --json                 print the report as JSON, with fixes and grouped actions
  --brief                compact JSON for agents: issues, hints, source files and fixes
  --format <name>        output format: terminal, json, brief, sarif, github, markdown
  --config <file>        path to shipcard.config.json (auto-loaded if present)
  --print-config         print the merged config (config file + CLI flags) and exit
  --site-url <url>       intended production origin (for host inference & localhost audits)
  --compare <file>       compare current run against a previous --json / --brief report
  --baseline <file>      fail (exit 1) only on new issues or score drops vs a saved report
  --update-baseline      write the current audit to --baseline (default: ${DEFAULT_BASELINE_PATH})
  --fail-below <n>       exit 1 if overall score < n (0-100)
  --fail-on <warn|fail>  exit 1 if any page has status warn or fail
  --timeout <ms>         network timeout in milliseconds
  --no-images            skip image validation
  --no-discovery         skip robots.txt, sitemap, llms.txt, meta robots and JSON-LD checks
  --offline              check local files only; never fetch remote images
  --ignore <pattern>     skip matching paths or basenames (repeatable)
  --include-redirects    include meta-refresh redirect stub pages
  --failures-only        hide passing pages in terminal, --brief and --json output
  --verbose              expand collapsed path-pattern rows in terminal output
  --sitemap              treat URL target as an XML sitemap
  --max-pages <n>        max pages to audit (default: 50 for sitemaps, unlimited for folders)
  --concurrency <n>      max pages audited in parallel (default: 8 folders, 5 sitemaps)
  --preview [file]       write HTML card previews (default: ${DEFAULT_PREVIEW_PATH})
  --embed                with --preview, inline local images as data URIs
  --output <file>        write the full report to a file (prints a compact summary to stdout)
  --watch                re-run when local target files change
  -h, --help             show help
  -V, --version          show version

Exit codes:
  0  audit ran (and passed any --fail-below / --fail-on gate)
  1  a --fail-below / --fail-on gate failed (or check-image found errors)
  2  usage error, target not found, or the audit could not run

Examples:
  shipcard ./dist --offline --ignore 404.html
  shipcard --offline --brief --failures-only          compact JSON for AI agents
  shipcard http://localhost:3000 --site-url https://acme.dev --brief
  shipcard mcp                                        run MCP server over stdio
  shipcard init --all                                 wire MCP + agent skill + AGENTS.md
  shipcard check-image public/og.png
  shipcard explain og-image-too-small
`;

function normalizePreviewArg(argv: string[]): string[] {
  // Determine whether a positional target already exists outside --preview so
  // `shipcard --preview ./dist` keeps `./dist` as the target instead of the preview path.
  const positionalsOutsidePreview: number[] = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--") {
      for (let j = i + 1; j < argv.length; j++) positionalsOutsidePreview.push(j);
      break;
    }
    if (VALUE_FLAGS.has(arg)) {
      i++;
      continue;
    }
    if (arg === "--preview" || arg.startsWith("--preview=")) continue;
    if (arg === "-" || !arg.startsWith("-")) positionalsOutsidePreview.push(i);
  }

  const normalized: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--preview") {
      const next = argv[i + 1];
      const nextIsFlag = !next || (next.startsWith("-") && next !== "-");
      const otherPositionals = positionalsOutsidePreview.filter((idx) => idx !== i + 1);
      if (nextIsFlag || next === "-" || otherPositionals.length === 0) {
        normalized.push("--preview", DEFAULT_PREVIEW_PATH);
      } else {
        normalized.push("--preview", next);
        i++;
      }
      continue;
    }
    normalized.push(arg);
  }
  return normalized;
}

function parseCli(argv: string[]): { target: string; opts: CliOptions } | "help" | "version" {
  const normalized = normalizePreviewArg(argv);

  const { values, positionals } = parseArgs({
    args: normalized,
    allowPositionals: true,
    strict: true,
    options: {
      json: { type: "boolean", default: false },
      brief: { type: "boolean", default: false },
      format: { type: "string" },
      config: { type: "string" },
      "print-config": { type: "boolean", default: false },
      "fail-below": { type: "string" },
      "fail-on": { type: "string" },
      timeout: { type: "string" },
      "no-images": { type: "boolean", default: false },
      "no-discovery": { type: "boolean", default: false },
      offline: { type: "boolean", default: false },
      preview: { type: "string" },
      output: { type: "string" },
      watch: { type: "boolean", default: false },
      embed: { type: "boolean", default: false },
      ignore: { type: "string", multiple: true, default: [] },
      "include-redirects": { type: "boolean", default: false },
      "failures-only": { type: "boolean", default: false },
      verbose: { type: "boolean", default: false },
      sitemap: { type: "boolean", default: false },
      "max-pages": { type: "string" },
      concurrency: { type: "string" },
      "site-url": { type: "string" },
      compare: { type: "string" },
      baseline: { type: "string" },
      "update-baseline": { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
      version: { type: "boolean", short: "V", default: false },
    },
  });

  if (values.help) return "help";
  if (values.version) return "version";

  const targetExplicit = positionals.length > 0;
  const target = positionals[0] ?? ".";
  if (positionals.length > 1) {
    throw new Error(`Unexpected arguments: ${positionals.slice(1).join(" ")}`);
  }

  return {
    target,
    opts: {
      targetExplicit,
      json: !!values.json || !!values.brief,
      brief: !!values.brief,
      format: values.format as string | undefined,
      config: values.config as string | undefined,
      printConfig: !!values["print-config"],
      failBelow: values["fail-below"] as string | undefined,
      failOn: values["fail-on"] as string | undefined,
      timeout: values.timeout as string | undefined,
      noImages: !!values["no-images"],
      noDiscovery: !!values["no-discovery"],
      images: !values["no-images"],
      discovery: !values["no-discovery"],
      offline: !!values.offline,
      preview: values.preview as string | undefined,
      output: values.output as string | undefined,
      watch: !!values.watch,
      embed: !!values.embed,
      ignore: (values.ignore as string[]) ?? [],
      includeRedirects: !!values["include-redirects"],
      failuresOnly: !!values["failures-only"],
      verbose: !!values.verbose,
      sitemap: !!values.sitemap,
      maxPages: values["max-pages"] as string | undefined,
      concurrency: values.concurrency as string | undefined,
      siteUrl: values["site-url"] as string | undefined,
      compare: values.compare as string | undefined,
      baseline: values.baseline as string | undefined,
      updateBaseline: !!values["update-baseline"],
    },
  };
}

async function runOnce(target: string, opts: CliOptions): Promise<{ code: number; report?: AuditReport }> {
  const format = resolveOutputFormat(opts);
  if (format instanceof Error) {
    emitError(opts.json, "bad-flag", format.message);
    return { code: EXIT_ERROR };
  }
  const wantsJsonError = opts.json || format === "json" || format === "brief" || format === "sarif";

  const failBelow = parseFailBelow(opts.failBelow);
  if (failBelow instanceof Error) {
    emitError(wantsJsonError, "bad-flag", failBelow.message);
    return { code: EXIT_ERROR };
  }

  const failOn = parseFailOn(opts.failOn);
  if (failOn instanceof Error) {
    emitError(wantsJsonError, "bad-flag", failOn.message);
    return { code: EXIT_ERROR };
  }

  const timeoutMs = parsePositiveInt(opts.timeout, "--timeout");
  if (timeoutMs instanceof Error) {
    emitError(wantsJsonError, "bad-flag", timeoutMs.message);
    return { code: EXIT_ERROR };
  }

  const maxPages = parsePositiveInt(opts.maxPages, "--max-pages");
  if (maxPages instanceof Error) {
    emitError(wantsJsonError, "bad-flag", maxPages.message);
    return { code: EXIT_ERROR };
  }

  const concurrency = parsePositiveInt(opts.concurrency, "--concurrency");
  if (concurrency instanceof Error) {
    emitError(wantsJsonError, "bad-flag", concurrency.message);
    return { code: EXIT_ERROR };
  }

  let report: AuditReport;
  try {
    report = await audit(target, {
      version: VERSION,
      timeoutMs: timeoutMs ?? undefined,
      validateImages: opts.images,
      discovery: opts.discovery,
      offline: opts.offline,
      ignore: opts.ignore.length > 0 ? opts.ignore : undefined,
      includeRedirects: opts.includeRedirects,
      sitemap: opts.sitemap,
      maxPages: maxPages ?? undefined,
      concurrency: concurrency ?? undefined,
      siteUrl: opts.siteUrl,
      platforms: opts.platforms,
      overrides: opts.overrides,
    });
  } catch (err) {
    if (err instanceof NoHtmlFilesError) {
      emitError(
        opts.json,
        "no-html-files",
        err.message,
        "Pass a built site folder such as ./dist, ./out, ./build, or ./public.",
      );
      return { code: EXIT_ERROR };
    }
    if (err instanceof NotHtmlError) {
      emitError(opts.json, "not-html", err.message);
      return { code: EXIT_ERROR };
    }
    const msg = describeFetchError(err);
    const code = msg.startsWith("Target not found") ? "target-not-found" : "audit-failed";
    const hint =
      code === "target-not-found"
        ? "Pass a URL, a folder (./dist), a .html file, or - for stdin."
        : undefined;
    emitError(opts.json, code, msg, hint);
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
        `Could not read --compare report "${opts.compare}": ${err instanceof Error ? err.message : String(err)}`,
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
      await fsp.writeFile(path.resolve(baselineFile), JSON.stringify(snapshot, null, 2) + "\n", "utf8");
      baselineUpdated = true;
    } catch (err) {
      emitError(
        wantsJsonError,
        "write-failed",
        `Could not write baseline "${baselineFile}": ${err instanceof Error ? err.message : String(err)}`,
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
        `Could not read --baseline report "${baselineFile}": ${err instanceof Error ? err.message : String(err)}`,
        `Run with --update-baseline to create ${baselineFile}.`,
      );
      return { code: EXIT_ERROR };
    }
  }

  const isJsonFormat = format === "json" || format === "brief";
  let renderedOutput: string;
  let plainOutputForFile: string;

  if (isJsonFormat) {
    const jsonPayload =
      format === "brief"
        ? toBriefReport(report, { failuresOnly: opts.failuresOnly, siteUrl: opts.siteUrl })
        : toJsonReport(report, { failuresOnly: opts.failuresOnly, siteUrl: opts.siteUrl });
    const extras: Record<string, unknown> = {};
    if (diff) extras.diff = diff;
    if (baselineResult && baselineFile) {
      extras.baseline = {
        file: baselineFile,
        passed: baselineResult.passed,
        reasons: baselineResult.reasons,
      };
    } else if (baselineUpdated && baselineFile) {
      extras.baseline = { file: baselineFile, updated: true };
    }
    renderedOutput = JSON.stringify({ ...jsonPayload, ...extras }, null, 2) + "\n";
    plainOutputForFile = renderedOutput;
  } else if (format === "sarif") {
    renderedOutput = JSON.stringify(renderSarif(report), null, 2) + "\n";
    plainOutputForFile = renderedOutput;
  } else if (format === "github") {
    renderedOutput = renderGithubAnnotations(report);
    plainOutputForFile = renderedOutput;
  } else if (format === "markdown") {
    renderedOutput = renderPrComment(report, {
      diff: diff ?? undefined,
      baseline: baselineResult ?? undefined,
      siteUrl: opts.siteUrl,
    });
    plainOutputForFile = renderedOutput;
  } else {
    const suffix =
      (baselineResult
        ? "\n" +
          (baselineResult.passed ? ansi.green("Baseline:") : ansi.red("Baseline:")) +
          "\n" +
          renderBaselineSummary(baselineResult)
        : diff
          ? "\n" + ansi.bold("Comparison:") + "\n" + renderDiffSummary(diff)
          : "") +
      (baselineUpdated && baselineFile ? `\n${ansi.dim(`Baseline updated: ${baselineFile}`)}\n` : "");
    renderedOutput =
      renderTerminal(report, { failuresOnly: opts.failuresOnly, verbose: opts.verbose }) + suffix;
    plainOutputForFile =
      renderTerminal(report, { color: false, failuresOnly: opts.failuresOnly, verbose: opts.verbose }) +
      (baselineResult
        ? "\nBaseline:\n" + renderBaselineSummary(baselineResult)
        : diff
          ? "\nComparison:\n" + renderDiffSummary(diff)
          : "");
  }

  if (opts.output) {
    try {
      await fsp.writeFile(path.resolve(opts.output), plainOutputForFile, "utf8");
      if (isJsonFormat) {
        const compact: Record<string, unknown> = {
          tool: "shipcard",
          version: VERSION,
          output: opts.output,
          summary: report.summary,
        };
        if (baselineResult && baselineFile) {
          compact.baseline = {
            file: baselineFile,
            passed: baselineResult.passed,
            reasons: baselineResult.reasons,
          };
        } else if (baselineUpdated && baselineFile) {
          compact.baseline = { file: baselineFile, updated: true };
        }
        process.stdout.write(JSON.stringify(compact) + "\n");
      } else {
        process.stdout.write(
          ansi.dim(
            `Report written to ${opts.output} (score ${report.summary.score}/100: ${report.summary.passed} pass, ${report.summary.warnings} warn, ${report.summary.failed} fail)\n`,
          ),
        );
      }
    } catch (err) {
      emitError(
        wantsJsonError,
        "write-failed",
        `Could not write --output: ${err instanceof Error ? err.message : String(err)}`,
      );
      return { code: EXIT_ERROR };
    }
  } else {
    process.stdout.write(renderedOutput);
  }

  if (opts.preview) {
    try {
      await fsp.writeFile(
        path.resolve(opts.preview),
        renderPreviewHtml(report, { embedLocalImages: opts.embed }),
        "utf8",
      );
      if (!isJsonFormat && format !== "sarif") {
        process.stdout.write(ansi.dim(`\nPreview written to ${opts.preview}\n`));
      }
    } catch (err) {
      emitError(
        wantsJsonError,
        "write-failed",
        `Could not write preview: ${err instanceof Error ? err.message : String(err)}`,
      );
      return { code: EXIT_ERROR };
    }
  }

  if (baselineResult && !baselineResult.passed) {
    if (!isJsonFormat && format !== "sarif" && format !== "github" && format !== "markdown") {
      process.stdout.write(
        ansi.red(`\nFailed: baseline check failed (${baselineResult.reasons.join(", ")}).\n`),
      );
    }
    return { code: EXIT_GATE_FAILED, report };
  }

  if (failBelow !== null && report.summary.score < failBelow) {
    if (!isJsonFormat && format !== "sarif") {
      process.stdout.write(
        ansi.red(`\nFailed: score ${report.summary.score} is below --fail-below ${failBelow}.\n`),
      );
    }
    return { code: EXIT_GATE_FAILED, report };
  }

  if (failOn === "fail" && report.summary.failed > 0) {
    if (!isJsonFormat && format !== "sarif") {
      process.stdout.write(
        ansi.red(`\nFailed: ${report.summary.failed} page(s) failed (--fail-on fail).\n`),
      );
    }
    return { code: EXIT_GATE_FAILED, report };
  }

  if (failOn === "warn" && (report.summary.failed > 0 || report.summary.warnings > 0)) {
    if (!isJsonFormat && format !== "sarif") {
      process.stdout.write(
        ansi.red(
          `\nFailed: ${report.summary.failed} failed, ${report.summary.warnings} warning (--fail-on warn).\n`,
        ),
      );
    }
    return { code: EXIT_GATE_FAILED, report };
  }

  return { code: EXIT_OK, report };
}

async function run(target: string, opts: CliOptions): Promise<number> {
  if (opts.watch && (target === "-" || /^https?:\/\//i.test(target))) {
    emitError(opts.json, "bad-flag", "--watch only supports local folders or .html files.");
    return EXIT_ERROR;
  }

  const result = await runOnce(target, opts);
  if (!opts.watch) return result.code;

  const watchRoot = path.resolve(target);
  const ignoredOutputs = new Set(
    [opts.preview, opts.output].filter((p): p is string => !!p).map((p) => path.resolve(p)),
  );

  process.stderr.write(ansi.dim(`[watch] Watching ${target} (Ctrl-C to stop)\n`));

  let timer: NodeJS.Timeout | null = null;
  let running = false;
  let pending = false;

  const kick = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(async () => {
      if (running) {
        pending = true;
        return;
      }
      running = true;
      process.stderr.write(ansi.dim("[watch] Re-running audit...\n"));
      try {
        await runOnce(target, opts);
      } finally {
        running = false;
        if (pending) {
          pending = false;
          kick();
        }
      }
    }, 200);
  };

  const onChange = (_event: string, filename: string | null) => {
    if (filename) {
      const text = String(filename);
      if (text.includes("node_modules")) return;
      const changedAbs = path.resolve(watchRoot, text);
      if (ignoredOutputs.has(changedAbs)) return;
    }
    kick();
  };

  let watcher: fs.FSWatcher;
  try {
    try {
      watcher = fs.watch(watchRoot, { recursive: true }, onChange);
    } catch {
      watcher = fs.watch(watchRoot, onChange);
      process.stderr.write(ansi.dim("[watch] Recursive watch unavailable; watching top level only\n"));
    }
    watcher.on("error", (err) => {
      process.stderr.write(ansi.red(`[watch] ${err.message}\n`));
    });
  } catch (err) {
    emitError(
      opts.json,
      "watch-failed",
      `Could not watch ${target}: ${err instanceof Error ? err.message : String(err)}`,
    );
    return EXIT_ERROR;
  }

  await new Promise<void>((resolve) => {
    const shutdown = () => {
      if (timer) clearTimeout(timer);
      watcher.close();
      resolve();
    };
    process.once("SIGINT", shutdown);
    process.once("SIGTERM", shutdown);
  });

  return EXIT_OK;
}

function resolveOutputFormat(opts: CliOptions): OutputFormat | Error {
  if (opts.format !== undefined) {
    const norm = opts.format.trim().toLowerCase() as OutputFormat;
    if (!OUTPUT_FORMATS.has(norm)) {
      return new Error(
        `--format must be one of ${[...OUTPUT_FORMATS].join(", ")}, got "${opts.format}".`,
      );
    }
    return norm;
  }
  if (opts.brief) return "brief";
  if (opts.json) return "json";
  return "terminal";
}

function parseFailBelow(value: string | undefined): number | null | Error {
  if (value === undefined) return null;
  const n = Number(value);
  if (value.trim() === "" || !Number.isFinite(n) || n < 0 || n > 100) {
    return new Error(`--fail-below must be a number between 0 and 100, got "${value}".`);
  }
  return n;
}

function parseFailOn(value: string | undefined): "warn" | "fail" | null | Error {
  if (value === undefined) return null;
  const norm = value.trim().toLowerCase();
  if (norm === "warn" || norm === "fail") return norm;
  return new Error(`--fail-on must be "warn" or "fail", got "${value}".`);
}

function parsePositiveInt(value: string | undefined, flag: string): number | null | Error {
  if (value === undefined) return null;
  const n = Number(value);
  if (value.trim() === "" || !Number.isInteger(n) || n <= 0) {
    return new Error(`${flag} must be a positive integer, got "${value}".`);
  }
  return n;
}

function emitError(json: boolean, code: string, message: string, hint?: string): void {
  if (json) {
    const body = {
      tool: "shipcard",
      version: VERSION,
      error: hint ? { code, message, hint } : { code, message },
    };
    process.stdout.write(JSON.stringify(body, null, 2) + "\n");
    return;
  }
  process.stderr.write(ansi.red(`shipcard: ${message}\n`));
  if (hint) process.stderr.write(ansi.dim(`hint: ${hint}\n`));
}

async function runExplain(args: string[]): Promise<number> {
  const wantsJson = args.includes("--json") || args.includes("--brief");
  let parsed;
  try {
    parsed = parseArgs({
      args,
      allowPositionals: true,
      strict: true,
      options: {
        json: { type: "boolean", default: false },
        brief: { type: "boolean", default: false },
        help: { type: "boolean", short: "h", default: false },
      },
    });
  } catch (err) {
    emitError(wantsJson, "bad-args", err instanceof Error ? err.message : String(err));
    return EXIT_ERROR;
  }

  if (parsed.values.help) {
    process.stdout.write("Usage: shipcard explain [code] [--json]\n");
    return EXIT_OK;
  }

  const query = parsed.positionals[0]?.trim();
  const asJson = !!parsed.values.json || !!parsed.values.brief;

  if (query && query in CODES) {
    const info = CODES[query as WarningCode];
    if (asJson) {
      process.stdout.write(JSON.stringify({ code: query, ...info }, null, 2) + "\n");
    } else {
      process.stdout.write(`${ansi.bold(query)} (${info.severity})\n  Meaning: ${info.about}\n  Fix:     ${info.fix}\n`);
    }
    return EXIT_OK;
  }

  const matches = Object.entries(CODES).filter(
    ([code, info]) =>
      !query ||
      code.toLowerCase().includes(query.toLowerCase()) ||
      info.about.toLowerCase().includes(query.toLowerCase()),
  );
  if (matches.length === 0) {
    emitError(asJson, "bad-args", `Unknown warning code: "${query}".`, "Run shipcard explain with no code to list all codes.");
    return EXIT_ERROR;
  }

  if (asJson) {
    process.stdout.write(
      JSON.stringify(
        matches.map(([code, info]) => ({ code, ...info })),
        null,
        2,
      ) + "\n",
    );
  } else {
    const width = Math.max(...matches.map(([c]) => c.length));
    for (const [code, info] of matches) {
      process.stdout.write(`${code.padEnd(width)}  ${info.severity.padEnd(7)}  ${info.fix}\n`);
    }
  }
  return EXIT_OK;
}

async function runCheckImage(args: string[]): Promise<number> {
  const wantsJson = args.includes("--json") || args.includes("--brief");
  let parsed;
  try {
    parsed = parseArgs({
      args,
      allowPositionals: true,
      strict: true,
      options: {
        json: { type: "boolean", default: false },
        brief: { type: "boolean", default: false },
        timeout: { type: "string" },
        help: { type: "boolean", short: "h", default: false },
      },
    });
  } catch (err) {
    emitError(wantsJson, "bad-args", err instanceof Error ? err.message : String(err));
    return EXIT_ERROR;
  }

  if (parsed.values.help) {
    process.stdout.write("Usage: shipcard check-image <path-or-url> [--json] [--timeout <ms>]\n");
    return EXIT_OK;
  }

  const source = parsed.positionals[0];
  const asJson = !!parsed.values.json || !!parsed.values.brief;
  if (!source) {
    emitError(asJson, "bad-args", "Missing image path or URL.", "Usage: shipcard check-image <path-or-url>");
    return EXIT_ERROR;
  }

  const timeoutMs = parsePositiveInt(parsed.values.timeout as string | undefined, "--timeout");
  if (timeoutMs instanceof Error) {
    emitError(asJson, "bad-flag", timeoutMs.message);
    return EXIT_ERROR;
  }

  const resolved = isHttpUrl(source) ? source : path.resolve(source);
  const result = await validateImage(resolved, { timeoutMs: timeoutMs ?? undefined });
  const meetsRecommended =
    result.found &&
    result.width !== null &&
    result.height !== null &&
    result.width >= RECOMMENDED_IMAGE_WIDTH &&
    result.height >= RECOMMENDED_IMAGE_HEIGHT &&
    result.format !== "svg" &&
    result.format !== "avif" &&
    (result.sizeBytes === null || result.sizeBytes <= MAX_IMAGE_BYTES);
  const whatsappSafe = result.sizeBytes !== null ? result.sizeBytes <= 600 * 1024 : null;

  if (asJson) {
    process.stdout.write(
      JSON.stringify({ tool: "shipcard", version: VERSION, ...result, meetsRecommended, whatsappSafe }, null, 2) + "\n",
    );
  } else {
    const icon = result.found && meetsRecommended ? ansi.green("✓") : ansi.red("✕");
    process.stdout.write(`${icon} ${source}\n`);
    if (result.width && result.height) process.stdout.write(`  Dimensions: ${result.width}x${result.height}\n`);
    if (result.format) process.stdout.write(`  Format:     ${result.format}\n`);
    if (result.sizeBytes !== null) {
      process.stdout.write(
        `  Size:       ${formatBytes(result.sizeBytes)}${whatsappSafe === false ? " (over 600 KB WhatsApp limit)" : ""}\n`,
      );
    }
    for (const w of result.warnings) {
      if (w.code === "og-image-relative") continue;
      process.stdout.write(`  • [${w.code}] ${w.message}\n`);
    }
  }

  const hasError = !result.found || result.warnings.some((w) => w.severity === "error");
  return hasError ? EXIT_GATE_FAILED : EXIT_OK;
}

async function runInit(args: string[]): Promise<number> {
  const wantsJson = args.includes("--json") || args.includes("--brief");
  let parsed;
  try {
    parsed = parseArgs({
      args,
      allowPositionals: true,
      strict: true,
      options: {
        mcp: { type: "boolean", default: false },
        skill: { type: "boolean", default: false },
        agents: { type: "boolean", default: false },
        config: { type: "boolean", default: false },
        ci: { type: "boolean", default: false },
        all: { type: "boolean", default: false },
        "dry-run": { type: "boolean", default: false },
        json: { type: "boolean", default: false },
        brief: { type: "boolean", default: false },
        help: { type: "boolean", short: "h", default: false },
      },
    });
  } catch (err) {
    emitError(wantsJson, "bad-args", err instanceof Error ? err.message : String(err));
    return EXIT_ERROR;
  }

  if (parsed.values.help) {
    process.stdout.write(
      "Usage: shipcard init [dir] [--mcp] [--skill] [--agents] [--config] [--ci] [--all] [--dry-run] [--json]\n",
    );
    return EXIT_OK;
  }

  const dir = parsed.positionals[0] ?? ".";
  const asJson = !!parsed.values.json || !!parsed.values.brief;
  try {
    const result = await initAgentSetup(dir, {
      mcp: !!parsed.values.mcp || !!parsed.values.all,
      skill: !!parsed.values.skill || !!parsed.values.all,
      agents: !!parsed.values.agents || !!parsed.values.all,
      config: !!parsed.values.config,
      ci: !!parsed.values.ci,
      dryRun: !!parsed.values["dry-run"],
    });
    if (asJson) {
      process.stdout.write(JSON.stringify({ tool: "shipcard", version: VERSION, ...result }, null, 2) + "\n");
    } else {
      process.stdout.write(
        `${ansi.bold(ansi.cyan("shipcard init"))}${result.framework ? ` (${result.framework})` : ""}${result.dryRun ? " [dry-run]" : ""}\n`,
      );
      for (const a of result.actions) {
        const badge = a.status === "unchanged" ? ansi.dim("=") : ansi.green("+");
        process.stdout.write(`  ${badge} ${a.file} (${a.status}): ${a.detail}\n`);
      }
    }
    return EXIT_OK;
  } catch (err) {
    emitError(asJson, "write-failed", err instanceof Error ? err.message : String(err));
    return EXIT_ERROR;
  }
}

async function runFix(args: string[]): Promise<number> {
  const wantsJson = args.includes("--json") || args.includes("--brief");
  let parsed;
  try {
    parsed = parseArgs({
      args,
      allowPositionals: true,
      strict: true,
      options: {
        "dry-run": { type: "boolean", default: false },
        "site-url": { type: "string" },
        ignore: { type: "string", multiple: true, default: [] },
        "include-redirects": { type: "boolean", default: false },
        "max-pages": { type: "string" },
        json: { type: "boolean", default: false },
        brief: { type: "boolean", default: false },
        help: { type: "boolean", short: "h", default: false },
      },
    });
  } catch (err) {
    emitError(wantsJson, "bad-args", err instanceof Error ? err.message : String(err));
    return EXIT_ERROR;
  }

  if (parsed.values.help) {
    process.stdout.write(
      "Usage: shipcard fix [target] [--dry-run] [--site-url <url>] [--ignore <glob>] [--json]\n",
    );
    return EXIT_OK;
  }

  const maxPages = parsePositiveInt(parsed.values["max-pages"] as string | undefined, "--max-pages");
  if (maxPages instanceof Error) {
    emitError(wantsJson, "bad-flag", maxPages.message);
    return EXIT_ERROR;
  }

  const target = parsed.positionals[0] ?? ".";
  const asJson = !!parsed.values.json || !!parsed.values.brief;
  try {
    const result = await fixSite(target, {
      dryRun: !!parsed.values["dry-run"],
      siteUrl: parsed.values["site-url"] as string | undefined,
      ignore: (parsed.values.ignore as string[]).length > 0 ? (parsed.values.ignore as string[]) : undefined,
      includeRedirects: !!parsed.values["include-redirects"],
      maxPages: maxPages ?? undefined,
    });

    if (asJson) {
      process.stdout.write(JSON.stringify({ tool: "shipcard", version: VERSION, ...result }, null, 2) + "\n");
      return EXIT_OK;
    }

    process.stdout.write(
      `${ansi.bold(ansi.cyan("shipcard fix"))}${result.dryRun ? " [dry-run]" : ""} (${result.filesChanged} of ${result.filesScanned} file(s) ${result.dryRun ? "would change" : "updated"}, ${result.appliedCount} fix(es))\n`,
    );
    for (const page of result.pages) {
      if (page.applied.length === 0 && page.needsCopy.length === 0) continue;
      process.stdout.write(`\n${ansi.bold(page.path)}\n`);
      for (const a of page.applied) {
        process.stdout.write(`  ${ansi.green("+")} ${a.label}\n`);
      }
      for (const n of page.needsCopy) {
        process.stdout.write(`  ${ansi.yellow("·")} ${n.label} ${ansi.dim(`(${n.reason})`)}\n`);
      }
      if (page.diff) {
        process.stdout.write("\n" + ansi.dim(page.diff));
      }
    }
    return EXIT_OK;
  } catch (err) {
    emitError(asJson, "fix-failed", err instanceof Error ? err.message : String(err));
    return EXIT_ERROR;
  }
}

function mergeConfigWithCli(
  cliTarget: string,
  cliOpts: CliOptions,
  config: ShipcardConfig,
): { target: string; opts: CliOptions } {
  const target = cliOpts.targetExplicit ? cliTarget : (config.target ?? cliTarget);
  const format =
    cliOpts.format ??
    (cliOpts.brief ? "brief" : cliOpts.json ? "json" : config.format);
  const json = cliOpts.json || format === "json" || format === "brief";
  const brief = cliOpts.brief || format === "brief";

  return {
    target,
    opts: {
      ...cliOpts,
      json,
      brief,
      format,
      siteUrl: cliOpts.siteUrl ?? config.siteUrl,
      ignore: cliOpts.ignore.length > 0 ? cliOpts.ignore : (config.ignore ?? []),
      failBelow:
        cliOpts.failBelow ??
        (config.failBelow !== undefined ? String(config.failBelow) : undefined),
      failOn: cliOpts.failOn ?? config.failOn,
      timeout:
        cliOpts.timeout ??
        (config.timeout !== undefined ? String(config.timeout) : undefined),
      maxPages:
        cliOpts.maxPages ??
        (config.maxPages !== undefined ? String(config.maxPages) : undefined),
      concurrency:
        cliOpts.concurrency ??
        (config.concurrency !== undefined ? String(config.concurrency) : undefined),
      offline: cliOpts.offline || !!config.offline,
      images: cliOpts.noImages ? false : (config.images ?? true),
      discovery: cliOpts.noDiscovery ? false : (config.discovery ?? true),
      includeRedirects: cliOpts.includeRedirects || !!config.includeRedirects,
      failuresOnly: cliOpts.failuresOnly || !!config.failuresOnly,
      baseline: cliOpts.baseline ?? config.baseline,
      platforms: config.platforms,
      overrides: config.overrides,
    },
  };
}

async function main(): Promise<number> {
  // Node's 250 ms happy-eyeballs per-address attempt timeout can fail on slower dual-stack networks;
  // raise it unless the caller explicitly passed a higher value via Node flags.
  if (
    typeof net.getDefaultAutoSelectFamilyAttemptTimeout === "function" &&
    typeof net.setDefaultAutoSelectFamilyAttemptTimeout === "function" &&
    net.getDefaultAutoSelectFamilyAttemptTimeout() < 1000
  ) {
    net.setDefaultAutoSelectFamilyAttemptTimeout(1000);
  }

  const rawArgs = process.argv.slice(2);
  const sub = rawArgs[0];
  if (sub === "mcp") {
    if (rawArgs.includes("--help") || rawArgs.includes("-h")) {
      process.stdout.write(
        "Usage: shipcard mcp\n\nStarts the shipcard MCP stdio server (JSON-RPC 2.0 over stdin/stdout).\nTools: audit_site, audit_url, check_image, explain_code, compare_reports.\n",
      );
      return EXIT_OK;
    }
    return runMcpServer();
  }
  if (sub === "init") {
    return runInit(rawArgs.slice(1));
  }
  if (sub === "fix") {
    return runFix(rawArgs.slice(1));
  }
  if (sub === "explain") {
    return runExplain(rawArgs.slice(1));
  }
  if (sub === "check-image") {
    return runCheckImage(rawArgs.slice(1));
  }

  const wantsJson = rawArgs.includes("--json") || rawArgs.includes("--brief");

  let parsed: ReturnType<typeof parseCli>;
  try {
    parsed = parseCli(rawArgs);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    emitError(wantsJson, "bad-args", msg, "Run shipcard --help for usage.");
    return EXIT_ERROR;
  }

  if (parsed === "help") {
    process.stdout.write(HELP);
    return EXIT_OK;
  }
  if (parsed === "version") {
    process.stdout.write(VERSION + "\n");
    return EXIT_OK;
  }

  let loadedConfig = null;
  try {
    loadedConfig = await loadConfig({ configPath: parsed.opts.config });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    emitError(wantsJson, err instanceof ConfigError ? "bad-config" : "audit-failed", msg);
    return EXIT_ERROR;
  }

  const merged = loadedConfig
    ? mergeConfigWithCli(parsed.target, parsed.opts, loadedConfig.config)
    : { target: parsed.target, opts: parsed.opts };

  if (merged.opts.printConfig) {
    const resolvedFormat = resolveOutputFormat(merged.opts);
    const printable = {
      source: loadedConfig?.source ?? null,
      target: merged.target,
      siteUrl: merged.opts.siteUrl ?? null,
      format: resolvedFormat instanceof Error ? merged.opts.format : resolvedFormat,
      offline: merged.opts.offline,
      images: merged.opts.images,
      discovery: merged.opts.discovery,
      includeRedirects: merged.opts.includeRedirects,
      failuresOnly: merged.opts.failuresOnly,
      ignore: merged.opts.ignore,
      failBelow: merged.opts.failBelow ? Number(merged.opts.failBelow) : null,
      failOn: merged.opts.failOn ?? null,
      timeout: merged.opts.timeout ? Number(merged.opts.timeout) : null,
      maxPages: merged.opts.maxPages ? Number(merged.opts.maxPages) : null,
      concurrency: merged.opts.concurrency ? Number(merged.opts.concurrency) : null,
      baseline: merged.opts.baseline ?? null,
      platforms: merged.opts.platforms ?? null,
      overrides: merged.opts.overrides ?? [],
    };
    process.stdout.write(JSON.stringify(printable, null, 2) + "\n");
    return EXIT_OK;
  }

  return run(merged.target, merged.opts);
}

/**
 * Exit once stdout and stderr have flushed. On a pipe (`shipcard --json | jq`)
 * writes are asynchronous, and a bare process.exit() cuts the output off at
 * 64 KB.
 */
async function exitAfterFlush(code: number): Promise<never> {
  const flushed = (stream: NodeJS.WriteStream) =>
    new Promise<void>((resolve) => stream.write("", () => resolve()));
  await Promise.all([flushed(process.stdout), flushed(process.stderr)]);
  process.exit(code);
}

main()
  .catch((err) => {
    const wantsJson = process.argv.includes("--json") || process.argv.includes("--brief");
    emitError(wantsJson, "unexpected", describeFetchError(err));
    return EXIT_ERROR;
  })
  .then(exitAfterFlush);
