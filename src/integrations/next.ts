import fsp from "node:fs/promises";
import path from "node:path";
import {
  runPluginAudit,
  ShipcardGateError,
  type PluginAuditOutcome,
  type ShipcardPluginOptions,
} from "./shared.js";

export type ShipcardNextOptions = ShipcardPluginOptions & {
  /** Project root directory (defaults to `process.cwd()`). */
  rootDir?: string;
  /** Explicit built output directory. Auto-detects `./out`, `.next/server/app`, or `.next/server/pages`. */
  outDir?: string;
};

const NEXT_OUTPUT_CANDIDATES = [
  "out",
  ".next/server/app",
  ".next/server/pages",
] as const;

/**
 * Post-build helper for Next.js (App Router, Pages Router, and static `output: "export"`).
 * Works with both Turbopack and Webpack builds without touching `next.config.*`.
 *
 * Typical usage in `package.json`:
 * `"postbuild": "node -e \"import('@otterolie/shipcard/next').then(m => m.auditNextBuild({ failOn: 'fail' }))\""`
 */
export async function auditNextBuild(
  options: ShipcardNextOptions = {},
): Promise<PluginAuditOutcome | null> {
  if (options.enabled === false) return null;
  const projectRoot = path.resolve(options.rootDir ?? process.cwd());
  const outDir = options.outDir
    ? path.resolve(projectRoot, options.outDir)
    : await resolveNextOutputDir(projectRoot);

  if (!outDir) return null;
  return runPluginAudit(outDir, projectRoot, options, { ignoreNoHtml: true });
}

async function resolveNextOutputDir(projectRoot: string): Promise<string | null> {
  for (const rel of NEXT_OUTPUT_CANDIDATES) {
    const candidate = path.join(projectRoot, rel);
    const st = await fsp.stat(candidate).catch(() => null);
    if (st?.isDirectory()) return candidate;
  }
  return null;
}

export {
  auditNextBuild as shipcardNext,
  ShipcardGateError,
  type PluginAuditOutcome,
  type ShipcardPluginOptions,
};
export default auditNextBuild;
