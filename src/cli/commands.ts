import { parseArgs } from "node:util";
import { lookupCode } from "../codes.js";
import { fixSite } from "../fixes/run.js";
import { generateLlmsTxt } from "../generators/llms.js";
import { generateOgImage, OG_THEMES, type OgTheme } from "../generators/og-image.js";
import { shrinkImage, type ShrinkFormat } from "../generators/shrink.js";
import { assessImage } from "../image/validate.js";
import { WHATSAPP_MAX_IMAGE_BYTES } from "../limits.js";
import * as ansi from "../render/ansi.js";
import { errorMessage } from "../util/http.js";
import { formatBytes } from "../util/text.js";
import { VERSION } from "../version.js";
import { FlagError, parsePositiveInt } from "./args.js";
import { initAgentSetup } from "./init.js";
import { emitError, EXIT_ERROR, EXIT_GATE_FAILED, EXIT_OK } from "./io.js";

export async function runExplain(args: string[]): Promise<number> {
  const wantsJson = args.includes("--json") || args.includes("--brief");
  let values;
  let positionals;
  try {
    ({ values, positionals } = parseArgs({
      args,
      allowPositionals: true,
      strict: true,
      options: {
        json: { type: "boolean", default: false },
        brief: { type: "boolean", default: false },
        help: { type: "boolean", short: "h", default: false },
      },
    }));
  } catch (err) {
    emitError(wantsJson, "bad-args", errorMessage(err));
    return EXIT_ERROR;
  }

  if (values.help) {
    process.stdout.write("Usage: shipcard explain [code] [--json]\n");
    return EXIT_OK;
  }

  const asJson = values.json || values.brief;
  if (positionals.length > 1) {
    emitError(asJson, "bad-args", `Unexpected arguments: ${positionals.slice(1).join(" ")}`);
    return EXIT_ERROR;
  }

  const query = positionals[0]?.trim() ?? "";
  const { exact, matches } = lookupCode(query);

  if (exact) {
    if (asJson) {
      process.stdout.write(JSON.stringify({ code: exact.code, ...exact.info }, null, 2) + "\n");
    } else {
      process.stdout.write(
        `${ansi.bold(exact.code)} (${exact.info.severity})\n  Meaning: ${exact.info.about}\n  Fix:     ${exact.info.fix}\n`,
      );
    }
    return EXIT_OK;
  }

  if (matches.length === 0) {
    emitError(
      asJson,
      "bad-args",
      `Unknown warning code: "${query}".`,
      "Run shipcard explain with no code to list all codes.",
    );
    return EXIT_ERROR;
  }

  if (asJson) {
    process.stdout.write(
      JSON.stringify(
        matches.map(({ code, info }) => ({ code, ...info })),
        null,
        2,
      ) + "\n",
    );
  } else {
    const width = Math.max(...matches.map((m) => m.code.length));
    for (const { code, info } of matches) {
      process.stdout.write(`${code.padEnd(width)}  ${info.severity.padEnd(7)}  ${info.fix}\n`);
    }
  }
  return EXIT_OK;
}

export async function runCheckImage(args: string[]): Promise<number> {
  const wantsJson = args.includes("--json") || args.includes("--brief");
  let values;
  let positionals;
  try {
    ({ values, positionals } = parseArgs({
      args,
      allowPositionals: true,
      strict: true,
      options: {
        json: { type: "boolean", default: false },
        brief: { type: "boolean", default: false },
        timeout: { type: "string" },
        help: { type: "boolean", short: "h", default: false },
      },
    }));
  } catch (err) {
    emitError(wantsJson, "bad-args", errorMessage(err));
    return EXIT_ERROR;
  }

  if (values.help) {
    process.stdout.write("Usage: shipcard check-image <path-or-url> [--json] [--timeout <ms>]\n");
    return EXIT_OK;
  }

  const asJson = values.json || values.brief;
  const source = positionals[0];
  if (!source) {
    emitError(asJson, "bad-args", "Missing image path or URL.", "Usage: shipcard check-image <path-or-url>");
    return EXIT_ERROR;
  }
  if (positionals.length > 1) {
    emitError(asJson, "bad-args", `Unexpected arguments: ${positionals.slice(1).join(" ")}`);
    return EXIT_ERROR;
  }

  let timeoutMs: number | undefined;
  try {
    timeoutMs = parsePositiveInt(values.timeout, "--timeout");
  } catch (err) {
    emitError(asJson, err instanceof FlagError ? err.code : "bad-flag", errorMessage(err));
    return EXIT_ERROR;
  }

  const result = await assessImage(source, { timeoutMs });

  if (asJson) {
    process.stdout.write(JSON.stringify({ tool: "shipcard", version: VERSION, ...result }, null, 2) + "\n");
  } else {
    const icon = result.found && result.meetsRecommended ? ansi.green("✓") : ansi.red("✕");
    process.stdout.write(`${icon} ${source}\n`);
    if (result.width && result.height) process.stdout.write(`  Dimensions: ${result.width}x${result.height}\n`);
    if (result.format) process.stdout.write(`  Format:     ${result.format}\n`);
    if (result.sizeBytes !== null) {
      const waKb = Math.round(WHATSAPP_MAX_IMAGE_BYTES / 1024);
      process.stdout.write(
        `  Size:       ${formatBytes(result.sizeBytes)}${result.whatsappSafe === false ? ` (over ${waKb} KB WhatsApp limit)` : ""}\n`,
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

export async function runInit(args: string[]): Promise<number> {
  const wantsJson = args.includes("--json") || args.includes("--brief");
  let values;
  let positionals;
  try {
    ({ values, positionals } = parseArgs({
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
    }));
  } catch (err) {
    emitError(wantsJson, "bad-args", errorMessage(err));
    return EXIT_ERROR;
  }

  if (values.help) {
    process.stdout.write(
      "Usage: shipcard init [dir] [--mcp] [--skill] [--agents] [--config] [--ci] [--all] [--dry-run] [--json]\n",
    );
    return EXIT_OK;
  }

  const asJson = values.json || values.brief;
  if (positionals.length > 1) {
    emitError(asJson, "bad-args", `Unexpected arguments: ${positionals.slice(1).join(" ")}`);
    return EXIT_ERROR;
  }

  const dir = positionals[0] ?? ".";
  try {
    const result = await initAgentSetup(dir, {
      mcp: values.mcp || values.all,
      skill: values.skill || values.all,
      agents: values.agents || values.all,
      config: values.config || values.all,
      ci: values.ci || values.all,
      dryRun: values["dry-run"],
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
    emitError(asJson, "write-failed", errorMessage(err));
    return EXIT_ERROR;
  }
}

export async function runFix(args: string[]): Promise<number> {
  const wantsJson = args.includes("--json") || args.includes("--brief");
  let values;
  let positionals;
  try {
    ({ values, positionals } = parseArgs({
      args,
      allowPositionals: true,
      strict: true,
      options: {
        "dry-run": { type: "boolean", default: false },
        "site-url": { type: "string" },
        ignore: { type: "string", multiple: true, default: [] as string[] },
        "include-redirects": { type: "boolean", default: false },
        "max-pages": { type: "string" },
        json: { type: "boolean", default: false },
        brief: { type: "boolean", default: false },
        help: { type: "boolean", short: "h", default: false },
      },
    }));
  } catch (err) {
    emitError(wantsJson, "bad-args", errorMessage(err));
    return EXIT_ERROR;
  }

  if (values.help) {
    process.stdout.write(
      "Usage: shipcard fix [target] [--dry-run] [--site-url <url>] [--ignore <glob>] [--json]\n",
    );
    return EXIT_OK;
  }

  const asJson = values.json || values.brief;
  if (positionals.length > 1) {
    emitError(asJson, "bad-args", `Unexpected arguments: ${positionals.slice(1).join(" ")}`);
    return EXIT_ERROR;
  }

  let maxPages: number | undefined;
  try {
    maxPages = parsePositiveInt(values["max-pages"], "--max-pages");
  } catch (err) {
    emitError(asJson, err instanceof FlagError ? err.code : "bad-flag", errorMessage(err));
    return EXIT_ERROR;
  }

  const target = positionals[0] ?? ".";
  try {
    const result = await fixSite(target, {
      dryRun: values["dry-run"],
      siteUrl: values["site-url"],
      ignore: values.ignore.length > 0 ? values.ignore : undefined,
      includeRedirects: values["include-redirects"],
      maxPages,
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
    emitError(asJson, "fix-failed", errorMessage(err));
    return EXIT_ERROR;
  }
}

export async function runLlms(args: string[]): Promise<number> {
  const wantsJson = args.includes("--json") || args.includes("--brief");
  const action = args[0];
  if (!action || action === "--help" || action === "-h") {
    process.stdout.write(
      "Usage: shipcard llms init [target] [--site-url <url>] [--title <text>] [--summary <text>] [--output <file>] [--force] [--dry-run] [--json]\n",
    );
    return EXIT_OK;
  }
  if (action !== "init") {
    emitError(
      wantsJson,
      "bad-args",
      `Unknown llms subcommand: "${action}".`,
      "Usage: shipcard llms init [target]",
    );
    return EXIT_ERROR;
  }

  let values;
  let positionals;
  try {
    ({ values, positionals } = parseArgs({
      args: args.slice(1),
      allowPositionals: true,
      strict: true,
      options: {
        "site-url": { type: "string" },
        title: { type: "string" },
        summary: { type: "string" },
        output: { type: "string" },
        ignore: { type: "string", multiple: true, default: [] as string[] },
        "max-pages": { type: "string" },
        "dry-run": { type: "boolean", default: false },
        force: { type: "boolean", default: false },
        json: { type: "boolean", default: false },
        brief: { type: "boolean", default: false },
        help: { type: "boolean", short: "h", default: false },
      },
    }));
  } catch (err) {
    emitError(wantsJson, "bad-args", errorMessage(err));
    return EXIT_ERROR;
  }

  if (values.help) {
    process.stdout.write(
      "Usage: shipcard llms init [target] [--site-url <url>] [--title <text>] [--summary <text>] [--output <file>] [--force] [--dry-run] [--json]\n",
    );
    return EXIT_OK;
  }

  const asJson = values.json || values.brief;
  if (positionals.length > 1) {
    emitError(asJson, "bad-args", `Unexpected arguments: ${positionals.slice(1).join(" ")}`);
    return EXIT_ERROR;
  }

  let maxPages: number | undefined;
  try {
    maxPages = parsePositiveInt(values["max-pages"], "--max-pages");
  } catch (err) {
    emitError(asJson, err instanceof FlagError ? err.code : "bad-flag", errorMessage(err));
    return EXIT_ERROR;
  }

  const target = positionals[0] ?? ".";
  try {
    const result = await generateLlmsTxt(target, {
      siteUrl: values["site-url"],
      title: values.title,
      summary: values.summary,
      output: values.output,
      ignore: values.ignore.length > 0 ? values.ignore : undefined,
      maxPages,
      dryRun: values["dry-run"],
      force: values.force,
    });

    if (asJson) {
      process.stdout.write(JSON.stringify({ tool: "shipcard", version: VERSION, ...result }, null, 2) + "\n");
      return EXIT_OK;
    }

    const badge =
      result.status === "skipped"
        ? ansi.yellow("!")
        : result.status === "unchanged"
          ? ansi.dim("=")
          : ansi.green("✓");
    process.stdout.write(
      `${ansi.bold(ansi.cyan("shipcard llms init"))}${result.dryRun ? " [dry-run]" : ""}\n`,
    );
    process.stdout.write(
      `  ${badge} ${result.outputPath} (${result.status}, ${result.pagesIncluded} page(s), ${result.sections} section(s))\n`,
    );
    if (result.status === "skipped") {
      process.stdout.write(ansi.dim("  Existing file kept; re-run with --force to overwrite.\n"));
    }
    if (!result.siteUrlInferred) {
      process.stdout.write(
        ansi.yellow("  Note: could not infer production domain; pass --site-url https://your-domain.com.\n"),
      );
    }
    if (result.dryRun) {
      process.stdout.write("\n" + result.content);
    }
    return EXIT_OK;
  } catch (err) {
    emitError(asJson, "llms-failed", errorMessage(err));
    return EXIT_ERROR;
  }
}

export async function runOgImage(args: string[]): Promise<number> {
  const wantsJson = args.includes("--json") || args.includes("--brief");
  let values;
  let positionals;
  try {
    ({ values, positionals } = parseArgs({
      args,
      allowPositionals: true,
      strict: true,
      options: {
        title: { type: "string" },
        subtitle: { type: "string" },
        site: { type: "string" },
        eyebrow: { type: "string" },
        "site-url": { type: "string" },
        theme: { type: "string" },
        accent: { type: "string" },
        logo: { type: "string" },
        font: { type: "string" },
        format: { type: "string" },
        output: { type: "string" },
        "dry-run": { type: "boolean", default: false },
        force: { type: "boolean", default: false },
        json: { type: "boolean", default: false },
        brief: { type: "boolean", default: false },
        help: { type: "boolean", short: "h", default: false },
      },
    }));
  } catch (err) {
    emitError(wantsJson, "bad-args", errorMessage(err));
    return EXIT_ERROR;
  }

  if (values.help) {
    process.stdout.write(
      `Usage: shipcard og-image [target] [--title <text>] [--subtitle <text>] [--site <domain>] [--eyebrow <text>] [--theme ${OG_THEMES.join("|")}] [--accent <#hex>] [--logo <file>] [--font <file>] [--format png|svg] [--output <file>] [--force] [--dry-run] [--json]\n`,
    );
    return EXIT_OK;
  }

  const asJson = values.json || values.brief;
  if (positionals.length > 1) {
    emitError(asJson, "bad-args", `Unexpected arguments: ${positionals.slice(1).join(" ")}`);
    return EXIT_ERROR;
  }

  let theme: OgTheme | undefined;
  if (values.theme !== undefined) {
    const norm = values.theme.trim().toLowerCase();
    if (!(OG_THEMES as readonly string[]).includes(norm)) {
      emitError(asJson, "bad-flag", `--theme must be one of ${OG_THEMES.join(", ")}, got "${values.theme}".`);
      return EXIT_ERROR;
    }
    theme = norm as OgTheme;
  }

  let format: "png" | "svg" | undefined;
  if (values.format !== undefined) {
    const norm = values.format.trim().toLowerCase();
    if (norm !== "png" && norm !== "svg") {
      emitError(asJson, "bad-flag", `--format must be "png" or "svg", got "${values.format}".`);
      return EXIT_ERROR;
    }
    format = norm;
  }

  const target = positionals[0] ?? ".";
  try {
    const result = await generateOgImage(target, {
      title: values.title,
      subtitle: values.subtitle,
      site: values.site,
      eyebrow: values.eyebrow,
      siteUrl: values["site-url"],
      theme,
      accent: values.accent,
      logo: values.logo,
      font: values.font,
      format,
      output: values.output,
      dryRun: values["dry-run"],
      force: values.force,
    });

    if (asJson) {
      process.stdout.write(JSON.stringify({ tool: "shipcard", version: VERSION, ...result }, null, 2) + "\n");
      return EXIT_OK;
    }

    const badge = result.status === "skipped" ? ansi.yellow("!") : ansi.green("✓");
    const sizeInfo = result.sizeBytes !== null ? `, ${formatBytes(result.sizeBytes)}` : "";
    process.stdout.write(
      `${ansi.bold(ansi.cyan("shipcard og-image"))}${result.dryRun ? " [dry-run]" : ""}\n`,
    );
    process.stdout.write(
      `  ${badge} ${result.outputPath} (${result.status}, ${result.width}x${result.height} ${result.format.toUpperCase()}${sizeInfo})\n`,
    );
    if (result.status === "skipped") {
      process.stdout.write(ansi.dim("  Existing file kept; re-run with --force to overwrite.\n"));
    } else {
      process.stdout.write(`\n${ansi.bold("Add to <head>:")}\n${result.snippet}\n`);
    }
    return EXIT_OK;
  } catch (err) {
    emitError(asJson, "og-image-failed", errorMessage(err));
    return EXIT_ERROR;
  }
}

export async function runShrink(args: string[]): Promise<number> {
  const wantsJson = args.includes("--json") || args.includes("--brief");
  let values;
  let positionals;
  try {
    ({ values, positionals } = parseArgs({
      args,
      allowPositionals: true,
      strict: true,
      options: {
        output: { type: "string" },
        width: { type: "string" },
        "max-kb": { type: "string" },
        format: { type: "string" },
        force: { type: "boolean", default: false },
        json: { type: "boolean", default: false },
        brief: { type: "boolean", default: false },
        help: { type: "boolean", short: "h", default: false },
      },
    }));
  } catch (err) {
    emitError(wantsJson, "bad-args", errorMessage(err));
    return EXIT_ERROR;
  }

  if (values.help) {
    process.stdout.write(
      "Usage: shipcard shrink <image> [--output <file>] [--width <px>] [--max-kb <kb>] [--format jpeg|webp] [--force] [--json]\n",
    );
    return EXIT_OK;
  }

  const asJson = values.json || values.brief;
  const inputFile = positionals[0];
  if (!inputFile) {
    emitError(asJson, "bad-args", "Missing image file path.", "Usage: shipcard shrink <image>");
    return EXIT_ERROR;
  }
  if (positionals.length > 1) {
    emitError(asJson, "bad-args", `Unexpected arguments: ${positionals.slice(1).join(" ")}`);
    return EXIT_ERROR;
  }

  let width: number | undefined;
  let maxKb: number | undefined;
  try {
    width = parsePositiveInt(values.width, "--width");
    maxKb = parsePositiveInt(values["max-kb"], "--max-kb");
  } catch (err) {
    emitError(asJson, err instanceof FlagError ? err.code : "bad-flag", errorMessage(err));
    return EXIT_ERROR;
  }

  let format: ShrinkFormat | undefined;
  if (values.format !== undefined) {
    const norm = values.format.trim().toLowerCase();
    if (norm === "jpg" || norm === "jpeg") format = "jpeg";
    else if (norm === "webp") format = "webp";
    else {
      emitError(asJson, "bad-flag", `--format must be "jpeg" or "webp", got "${values.format}".`);
      return EXIT_ERROR;
    }
  }

  try {
    const result = await shrinkImage(inputFile, {
      output: values.output,
      width,
      maxBytes: maxKb ? maxKb * 1024 : undefined,
      format,
      force: values.force,
    });
    const exitCode = result.meetsMaxBytes ? EXIT_OK : EXIT_GATE_FAILED;
    if (asJson) {
      process.stdout.write(JSON.stringify({ tool: "shipcard", version: VERSION, ...result }, null, 2) + "\n");
      return exitCode;
    }
    const icon = result.meetsMaxBytes ? ansi.green("✓") : ansi.yellow("!");
    process.stdout.write(`${ansi.bold(ansi.cyan("shipcard shrink"))}\n`);
    process.stdout.write(
      `  ${icon} ${result.outputPath} (${result.width}x${result.height} ${result.format.toUpperCase()}, ${formatBytes(result.beforeBytes)} → ${formatBytes(result.afterBytes)}, q=${result.quality})\n`,
    );
    if (!result.meetsMaxBytes) {
      const limit = formatBytes((maxKb ?? WHATSAPP_MAX_IMAGE_BYTES / 1024) * 1024);
      process.stdout.write(`  This is the smallest it gets at this width, and still over ${limit}. Try a smaller --width.\n`);
    }
    return exitCode;
  } catch (err) {
    emitError(asJson, "shrink-failed", errorMessage(err));
    return EXIT_ERROR;
  }
}
