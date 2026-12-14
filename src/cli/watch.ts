import fs from "node:fs";
import path from "node:path";
import * as ansi from "../render/ansi.js";
import { errorMessage } from "../util/http.js";
import { isHttpUrl } from "../util/url.js";
import { resolveOutputFormat, type CliOptions } from "./args.js";
import { emitError, EXIT_ERROR, EXIT_OK } from "./io.js";
import { runOnce } from "./run.js";

export async function runWatch(target: string, opts: CliOptions): Promise<number> {
  const format = resolveOutputFormat(opts);
  const wantsJsonError = opts.json || format === "json" || format === "brief" || format === "sarif";

  if (target === "-" || isHttpUrl(target)) {
    emitError(wantsJsonError, "bad-flag", "--watch only supports local folders or .html files.");
    return EXIT_ERROR;
  }

  await runOnce(target, opts);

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
      if (ignoredOutputs.has(path.resolve(watchRoot, text))) return;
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
    emitError(wantsJsonError, "watch-failed", `Could not watch ${target}: ${errorMessage(err)}`);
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
