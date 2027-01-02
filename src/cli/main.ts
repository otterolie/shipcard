#!/usr/bin/env node
import net from "node:net";
import { ConfigError, loadConfig } from "../config/load.js";
import { MCP_TOOLS, runMcpServer } from "../mcp/server.js";
import { describeFetchError, errorMessage } from "../util/http.js";
import { VERSION } from "../version.js";
import {
  FlagError,
  HELP,
  mergeConfigWithCli,
  parseCli,
  resolveOutputFormat,
  wantsJsonOutput,
} from "./args.js";
import { runCheckImage, runExplain, runFix, runInit, runLlms, runOgImage, runShrink } from "./commands.js";
import { emitError, EXIT_ERROR, EXIT_OK, exitAfterFlush } from "./io.js";
import { runOnce } from "./run.js";
import { runWatch } from "./watch.js";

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
      const names = MCP_TOOLS.map((t) => t.name).join(", ");
      process.stdout.write(
        `Usage: shipcard mcp\n\nStarts the shipcard MCP stdio server (JSON-RPC 2.0 over stdin/stdout).\nTools: ${names}.\n`,
      );
      return EXIT_OK;
    }
    return runMcpServer();
  }
  if (sub === "init") return runInit(rawArgs.slice(1));
  if (sub === "fix") return runFix(rawArgs.slice(1));
  if (sub === "llms") return runLlms(rawArgs.slice(1));
  if (sub === "og-image") return runOgImage(rawArgs.slice(1));
  if (sub === "shrink") return runShrink(rawArgs.slice(1));
  if (sub === "explain") return runExplain(rawArgs.slice(1));
  if (sub === "check-image") return runCheckImage(rawArgs.slice(1));

  const wantsJson = wantsJsonOutput(rawArgs);

  let parsed: ReturnType<typeof parseCli>;
  try {
    parsed = parseCli(rawArgs);
  } catch (err) {
    const code = err instanceof FlagError ? err.code : "bad-args";
    const hint = code === "bad-args" ? "Run shipcard --help for usage." : undefined;
    emitError(wantsJson, code, errorMessage(err), hint);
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
  if (!parsed.opts.noConfig) {
    try {
      loadedConfig = await loadConfig({ configPath: parsed.opts.config });
    } catch (err) {
      emitError(wantsJson, err instanceof ConfigError ? "bad-config" : "audit-failed", errorMessage(err));
      return EXIT_ERROR;
    }
  }

  const merged = loadedConfig
    ? mergeConfigWithCli(parsed.target, parsed.opts, loadedConfig.config, loadedConfig.dir)
    : {
        target: parsed.target,
        opts: {
          ...parsed.opts,
          images: parsed.opts.images ?? true,
          discovery: parsed.opts.discovery ?? true,
        },
      };

  if (merged.opts.printConfig) {
    const printable = {
      source: loadedConfig?.source ?? null,
      target: merged.target,
      siteUrl: merged.opts.siteUrl ?? null,
      as: merged.opts.as ?? null,
      format: resolveOutputFormat(merged.opts),
      offline: merged.opts.offline,
      images: merged.opts.images ?? true,
      discovery: merged.opts.discovery ?? true,
      includeRedirects: merged.opts.includeRedirects,
      failuresOnly: merged.opts.failuresOnly,
      ignore: merged.opts.ignore,
      failBelow: merged.opts.failBelow ?? null,
      failOn: merged.opts.failOn ?? null,
      timeout: merged.opts.timeout ?? null,
      maxPages: merged.opts.maxPages ?? null,
      concurrency: merged.opts.concurrency ?? null,
      baseline: merged.opts.baseline ?? null,
      platforms: merged.opts.platforms ?? null,
      overrides: merged.opts.overrides ?? [],
    };
    process.stdout.write(JSON.stringify(printable, null, 2) + "\n");
    return EXIT_OK;
  }

  if (merged.opts.watch) {
    return runWatch(merged.target, merged.opts);
  }
  return (await runOnce(merged.target, merged.opts)).code;
}

main()
  .catch((err) => {
    emitError(wantsJsonOutput(process.argv.slice(2)), "unexpected", describeFetchError(err));
    return EXIT_ERROR;
  })
  .then(exitAfterFlush);
