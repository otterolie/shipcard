import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  runPluginAudit,
  ShipcardGateError,
  type PluginAuditOutcome,
  type ShipcardPluginOptions,
} from "./shared.js";

export type ShipcardAstroOptions = ShipcardPluginOptions;

/** Minimal structural type matching Astro's `AstroIntegration` without requiring `astro` as a dependency. */
export type AstroIntegrationLike = {
  name: string;
  hooks: {
    "astro:config:done": (params: {
      config: { root: URL; site?: string };
    }) => void;
    "astro:build:done": (params: {
      dir: URL;
      logger?: { info: (message: string) => void; warn: (message: string) => void; error: (message: string) => void };
    }) => Promise<void>;
  };
};

/**
 * Astro integration that audits built HTML with shipcard after `astro build`.
 * Auto-loads `shipcard.config.json` (if present) and inherits `site` from `astro.config.*`.
 */
export function shipcard(options: ShipcardAstroOptions = {}): AstroIntegrationLike {
  let projectRoot = process.cwd();
  let astroSite: string | undefined;

  return {
    name: "@otterolie/shipcard",
    hooks: {
      "astro:config:done"({ config }) {
        if (config?.root) {
          projectRoot = toFsPath(config.root);
        }
        if (typeof config?.site === "string" && config.site.trim()) {
          astroSite = config.site.trim();
        }
      },
      async "astro:build:done"({ dir }) {
        const outDir = toFsPath(dir);
        await runPluginAudit(outDir, projectRoot, options, {
          fallbackSiteUrl: astroSite,
          ignoreNoHtml: true,
        });
      },
    },
  };
}

function toFsPath(value: URL | string): string {
  if (value instanceof URL) return fileURLToPath(value);
  if (value.startsWith("file://")) return fileURLToPath(value);
  return path.resolve(value);
}

export {
  shipcard as shipcardAstro,
  ShipcardGateError,
  type PluginAuditOutcome,
  type ShipcardPluginOptions,
};
export default shipcard;
