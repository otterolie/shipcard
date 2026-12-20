import fsp from "node:fs/promises";
import path from "node:path";
import {
  runPluginAudit,
  ShipcardGateError,
  type PluginAuditOutcome,
  type ShipcardPluginOptions,
} from "./shared.js";

export type ShipcardViteOptions = ShipcardPluginOptions;

/** Minimal structural type matching Vite's `Plugin` without requiring `vite` as a dependency. */
export type VitePluginLike = {
  name: string;
  apply: "build";
  configResolved: (config: {
    root?: string;
    build?: { outDir?: string; ssr?: boolean | string; lib?: unknown };
  }) => void;
  closeBundle: (error?: Error) => Promise<void>;
};

/**
 * Vite plugin that audits built HTML with shipcard in `closeBundle` after `vite build`.
 * Auto-loads `shipcard.config.json` (if present) and skips SSR, library, and failed builds.
 */
export function shipcard(options: ShipcardViteOptions = {}): VitePluginLike {
  let projectRoot = process.cwd();
  let outDir = path.resolve(projectRoot, "dist");
  let isSsr = false;
  let isLib = false;

  return {
    name: "@otterolie/shipcard",
    apply: "build",
    configResolved(config) {
      projectRoot = config?.root ? path.resolve(config.root) : process.cwd();
      outDir = path.resolve(projectRoot, config?.build?.outDir ?? "dist");
      isSsr = Boolean(config?.build?.ssr);
      isLib = Boolean(config?.build?.lib);
    },
    async closeBundle(error?: Error) {
      if (error || isSsr || isLib || options.enabled === false) return;
      const st = await fsp.stat(outDir).catch(() => null);
      if (!st?.isDirectory()) return;
      await runPluginAudit(outDir, projectRoot, options, { ignoreNoHtml: true });
    },
  };
}

export {
  shipcard as shipcardVite,
  ShipcardGateError,
  type PluginAuditOutcome,
  type ShipcardPluginOptions,
};
export default shipcard;
