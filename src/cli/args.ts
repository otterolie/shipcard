import path from "node:path";
import { parseArgs } from "node:util";
import type { ShipcardConfig } from "../config/load.js";
import {
  OUTPUT_FORMATS,
  type ConfigOverride,
  type OutputFormat,
  type PlatformConfig,
} from "../types.js";
import { resolveBotUserAgent } from "../util/bots.js";
import { isHttpUrl, isSitemapUrl } from "../util/url.js";
import { VERSION } from "../version.js";

export const DEFAULT_PREVIEW_PATH = "shipcard-preview.html";
export const DEFAULT_BASELINE_PATH = "shipcard-baseline.json";

const OUTPUT_FORMAT_SET = new Set<string>(OUTPUT_FORMATS);

export class FlagError extends Error {
  readonly code: "bad-args" | "bad-flag";
  constructor(code: "bad-args" | "bad-flag", message: string) {
    super(message);
    this.name = "FlagError";
    this.code = code;
  }
}

export type WriteTarget = {
  format: OutputFormat;
  file: string;
};

export type CliOptions = {
  /** Page URLs after the first, when several were passed. */
  moreUrls: string[];
  targetExplicit: boolean;
  json: boolean;
  brief: boolean;
  format?: OutputFormat;
  write: WriteTarget[];
  config?: string;
  noConfig: boolean;
  printConfig: boolean;
  failBelow?: number;
  failOn?: "warn" | "fail";
  timeout?: number;
  /** undefined means not passed on CLI (defer to config, default true). */
  images?: boolean;
  /** undefined means not passed on CLI (defer to config, default true). */
  discovery?: boolean;
  offline: boolean;
  /** undefined means neither --offline nor --no-offline was passed on CLI. */
  offlineExplicit?: boolean;
  preview?: string;
  output?: string;
  watch: boolean;
  embed: boolean;
  ignore: string[];
  includeRedirects: boolean;
  failuresOnly: boolean;
  verbose: boolean;
  sitemap: boolean;
  maxPages?: number;
  concurrency?: number;
  siteUrl?: string;
  as?: string;
  compare?: string;
  baseline?: string;
  updateBaseline: boolean;
  platforms?: PlatformConfig;
  overrides?: ConfigOverride[];
};

const MAIN_OPTIONS = {
  json: { type: "boolean", default: false },
  brief: { type: "boolean", default: false },
  format: { type: "string" },
  write: { type: "string", multiple: true, default: [] as string[] },
  config: { type: "string" },
  "no-config": { type: "boolean", default: false },
  "print-config": { type: "boolean", default: false },
  "fail-below": { type: "string" },
  "fail-on": { type: "string" },
  timeout: { type: "string" },
  "no-images": { type: "boolean", default: false },
  "no-discovery": { type: "boolean", default: false },
  offline: { type: "boolean", default: false },
  "no-offline": { type: "boolean", default: false },
  preview: { type: "string" },
  output: { type: "string" },
  watch: { type: "boolean", default: false },
  embed: { type: "boolean", default: false },
  ignore: { type: "string", multiple: true, default: [] as string[] },
  "include-redirects": { type: "boolean", default: false },
  "failures-only": { type: "boolean", default: false },
  verbose: { type: "boolean", default: false },
  sitemap: { type: "boolean", default: false },
  "max-pages": { type: "string" },
  concurrency: { type: "string" },
  "site-url": { type: "string" },
  as: { type: "string" },
  compare: { type: "string" },
  baseline: { type: "string" },
  "update-baseline": { type: "boolean", default: false },
  help: { type: "boolean", short: "h", default: false },
  version: { type: "boolean", short: "V", default: false },
} as const;

const VALUE_FLAGS = new Set(
  Object.entries(MAIN_OPTIONS)
    .filter(([name, spec]) => spec.type === "string" && name !== "preview")
    .map(([name]) => `--${name}`),
);

export const HELP = `shipcard ${VERSION}

Check social preview tags, and whether search engines and AI tools can find your site, before you ship.

Usage:
  shipcard [target] [options]
  shipcard <url> <url> ... [options]         audit several pages of one live site in one report
  shipcard og-image [target] [options]       generate a 1200x630 PNG og:image for your site
  shipcard shrink <image> [options]          compress a local og:image under 600 KB (requires sharp)
  shipcard llms init [target] [options]      generate a valid /llms.txt from your built site or sitemap
  shipcard fix [target] [--dry-run] [--json] splice safe tag fixes into static HTML files
  shipcard mcp                               start stdio MCP server for AI agents
  shipcard init [dir] [options]              set up .mcp.json, skill, AGENTS.md, config, or CI
  shipcard explain [code] [--json]           explain a warning code (or list all codes)
  shipcard check-image <path|url> [--json]   validate a single og:image asset

  target  URL, sitemap.xml URL, build folder, .html file, or - for stdin (default: .)

Options:
  --json                 print the full report as JSON (agents: --brief is much smaller)
  --brief                compact JSON for agents: issues, hints, source files and fixes
  --format <name>        output format: ${OUTPUT_FORMATS.join(", ")}
  --config <file>        path to shipcard.config.json (auto-loaded if present)
  --no-config            ignore shipcard.config.json and package.json#shipcard
  --print-config         print the merged config (config file + CLI flags) and exit
  --site-url <url>       intended production origin (for host inference & localhost audits)
  --as <bot>             fetch live URLs as a crawler (linkedin, facebook, x, slack, openai, claude, ...)
  --compare <file>       compare current run against a previous --json / --brief report
  --baseline <file>      fail (exit 1) only on new issues or score drops vs a saved report
  --update-baseline      write the current audit to --baseline (default: ${DEFAULT_BASELINE_PATH})
  --fail-below <n>       exit 1 if overall score < n (0-100)
  --fail-on <warn|fail>  exit 1 if any page has status warn or fail
  --timeout <ms>         network timeout in milliseconds
  --no-images            skip image validation
  --no-discovery         skip robots.txt, sitemap, llms.txt, meta robots and JSON-LD checks
  --offline              check local files only; never fetch remote images
  --no-offline           allow live fetches even when config sets offline: true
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
  --write <fmt>:<file>   write an extra report format to a file in the same run (repeatable)
  --watch                re-run when local target files change
  -h, --help             show help
  -V, --version          show version

Exit codes:
  0  audit ran (and passed any gate)
  1  a --fail-below, --fail-on, or --baseline gate failed (or check-image found errors)
  2  usage error, bad config, target not found, or the audit could not run

Examples:
  shipcard ./dist --offline --ignore 404.html
  shipcard --offline --brief --failures-only          compact JSON for AI agents
  shipcard http://localhost:3000 --site-url https://acme.dev --brief
  shipcard https://acme.dev https://acme.dev/pricing  check several live pages
  shipcard https://acme.dev/sitemap.xml --max-pages 5 check the first 5 pages of a sitemap
  shipcard mcp                                        run MCP server over stdio
  shipcard init --all                                 wire MCP, agent skill, AGENTS.md, config & CI
  shipcard init --config --ci                         add shipcard.config.json + GitHub workflow
  shipcard og-image --title "Acme" --site acme.dev    generate a 1200x630 PNG og:image
  shipcard shrink public/og.png                       compress an oversized og:image under 600 KB
  shipcard llms init ./dist --site-url https://acme.dev
  shipcard check-image public/og.png
  shipcard explain og-image-too-small
`;

/** Keep `shipcard --preview ./dist` from consuming `./dist` as the preview filename. */
function normalizePreviewArg(argv: string[]): string[] {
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
    if (arg === "--") {
      normalized.push(...argv.slice(i));
      break;
    }
    if (VALUE_FLAGS.has(arg)) {
      normalized.push(arg);
      if (i + 1 < argv.length) normalized.push(argv[++i]);
      continue;
    }
    if (arg === "--preview") {
      const next = argv[i + 1];
      const nextIsFlag = !next || (next.startsWith("-") && next !== "-");
      const otherPositionals = positionalsOutsidePreview.filter((idx) => idx !== i + 1);
      if (nextIsFlag || next === "-" || isHttpUrl(next) || otherPositionals.length === 0) {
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

export function wantsJsonOutput(argv: string[]): boolean {
  if (argv.includes("--json") || argv.includes("--brief")) return true;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    let val: string | undefined;
    if (arg === "--format") val = argv[i + 1];
    else if (arg.startsWith("--format=")) val = arg.slice("--format=".length);
    if (val) {
      const norm = val.trim().toLowerCase();
      if (norm === "json" || norm === "brief" || norm === "sarif") return true;
    }
  }
  return false;
}

export function parseCli(argv: string[]): { target: string; opts: CliOptions } | "help" | "version" {
  const normalized = normalizePreviewArg(argv);

  let values;
  let positionals;
  try {
    ({ values, positionals } = parseArgs({
      args: normalized,
      allowPositionals: true,
      strict: true,
      options: MAIN_OPTIONS,
    }));
  } catch (err) {
    throw new FlagError("bad-args", err instanceof Error ? err.message : String(err));
  }

  if (values.help) return "help";
  if (values.version) return "version";

  const targetExplicit = positionals.length > 0;
  const target = positionals[0] ?? ".";
  if (positionals.length > 1) {
    const other = positionals.find((p) => !isHttpUrl(p) || isSitemapUrl(p));
    if (other) {
      throw new FlagError("bad-args", `Unexpected arguments: ${positionals.slice(1).join(" ")}. Several targets must all be page URLs, and "${other}" is not one.`);
    }
    if (values.sitemap) throw new FlagError("bad-args", "--sitemap takes one sitemap URL.");
  }

  const format = parseOutputFormat(values.format);
  const write = parseWriteSpecs(values.write);
  const failBelow = parseFailBelow(values["fail-below"]);
  const failOn = parseFailOn(values["fail-on"]);
  const timeout = parsePositiveInt(values.timeout, "--timeout");
  const maxPages = parsePositiveInt(values["max-pages"], "--max-pages");
  const concurrency = parsePositiveInt(values.concurrency, "--concurrency");
  const as = parseBotFlag(values.as);

  if (values.offline && values["no-offline"]) {
    throw new FlagError("bad-flag", "Cannot pass both --offline and --no-offline.");
  }
  if (values.config && values["no-config"]) {
    throw new FlagError("bad-flag", "Cannot pass both --config and --no-config.");
  }

  const offlineExplicit = values.offline ? true : values["no-offline"] ? false : undefined;

  return {
    target,
    opts: {
      moreUrls: positionals.slice(1),
      targetExplicit,
      json: values.json || values.brief,
      brief: values.brief,
      format,
      write,
      config: values.config,
      noConfig: values["no-config"],
      printConfig: values["print-config"],
      failBelow,
      failOn,
      timeout,
      images: values["no-images"] ? false : undefined,
      discovery: values["no-discovery"] ? false : undefined,
      offline: offlineExplicit ?? false,
      offlineExplicit,
      preview: values.preview,
      output: values.output,
      watch: values.watch,
      embed: values.embed,
      ignore: values.ignore,
      includeRedirects: values["include-redirects"],
      failuresOnly: values["failures-only"],
      verbose: values.verbose,
      sitemap: values.sitemap,
      maxPages,
      concurrency,
      siteUrl: values["site-url"],
      as,
      compare: values.compare,
      baseline: values.baseline,
      updateBaseline: values["update-baseline"],
    },
  };
}

export function mergeConfigWithCli(
  cliTarget: string,
  cliOpts: CliOptions,
  config: ShipcardConfig,
  configDir?: string,
): { target: string; opts: CliOptions } {
  const resolveFromConfigDir = (value: string | undefined): string | undefined => {
    if (!value || !configDir) return value;
    if (value === "-" || isHttpUrl(value) || path.isAbsolute(value)) return value;
    if (path.resolve(configDir) === path.resolve(process.cwd())) return value;
    return path.resolve(configDir, value);
  };

  const target = cliOpts.targetExplicit
    ? cliTarget
    : (resolveFromConfigDir(config.target) ?? cliTarget);
  const format = cliOpts.format ?? (cliOpts.brief ? "brief" : cliOpts.json ? "json" : config.format);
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
      as: cliOpts.as ?? config.as,
      ignore: cliOpts.ignore.length > 0 ? cliOpts.ignore : (config.ignore ?? []),
      failBelow: cliOpts.failBelow ?? config.failBelow,
      failOn: cliOpts.failOn ?? config.failOn,
      timeout: cliOpts.timeout ?? config.timeout,
      maxPages: cliOpts.maxPages ?? config.maxPages,
      concurrency: cliOpts.concurrency ?? config.concurrency,
      offline: cliOpts.offlineExplicit !== undefined ? cliOpts.offlineExplicit : !!config.offline,
      images: cliOpts.images ?? config.images ?? true,
      discovery: cliOpts.discovery ?? config.discovery ?? true,
      includeRedirects: cliOpts.includeRedirects || !!config.includeRedirects,
      failuresOnly: cliOpts.failuresOnly || !!config.failuresOnly,
      baseline: cliOpts.baseline ?? resolveFromConfigDir(config.baseline),
      platforms: config.platforms,
      overrides: config.overrides,
    },
  };
}

export function resolveOutputFormat(opts: CliOptions): OutputFormat {
  if (opts.format) return opts.format;
  if (opts.brief) return "brief";
  if (opts.json) return "json";
  return "terminal";
}

export function parseOutputFormat(value: string | undefined): OutputFormat | undefined {
  if (value === undefined) return undefined;
  const norm = value.trim().toLowerCase();
  if (!OUTPUT_FORMAT_SET.has(norm)) {
    throw new FlagError(
      "bad-flag",
      `--format must be one of ${OUTPUT_FORMATS.join(", ")}, got "${value}".`,
    );
  }
  return norm as OutputFormat;
}

export function parseWriteSpecs(values: string[]): WriteTarget[] {
  return values.map((raw) => {
    const colon = raw.indexOf(":");
    const fmtRaw = colon > 0 ? raw.slice(0, colon) : "";
    const file = colon > 0 ? raw.slice(colon + 1).trim() : "";
    if (!fmtRaw || !file) {
      throw new FlagError(
        "bad-flag",
        `--write must be "<format>:<file>" (e.g. --write sarif:shipcard.sarif), got "${raw}".`,
      );
    }
    const format = parseOutputFormat(fmtRaw)!;
    return { format, file };
  });
}

export function parseFailBelow(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const n = Number(value);
  if (value.trim() === "" || !Number.isFinite(n) || n < 0 || n > 100) {
    throw new FlagError("bad-flag", `--fail-below must be a number between 0 and 100, got "${value}".`);
  }
  return n;
}

export function parseFailOn(value: string | undefined): "warn" | "fail" | undefined {
  if (value === undefined) return undefined;
  const norm = value.trim().toLowerCase();
  if (norm === "warn" || norm === "fail") return norm;
  throw new FlagError("bad-flag", `--fail-on must be "warn" or "fail", got "${value}".`);
}

export function parsePositiveInt(value: string | undefined, flag: string): number | undefined {
  if (value === undefined) return undefined;
  const n = Number(value);
  if (value.trim() === "" || !Number.isInteger(n) || n <= 0) {
    throw new FlagError("bad-flag", `${flag} must be a positive integer, got "${value}".`);
  }
  return n;
}

export function parseBotFlag(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  try {
    resolveBotUserAgent(value);
  } catch (err) {
    throw new FlagError("bad-flag", err instanceof Error ? err.message : String(err));
  }
  return value.trim();
}
