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
  /** Built output directory. By default it is found from `rootDir`: `./out`, or the prerendered pages in `.next`. */
  outDir?: string;
};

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
  const projectRoot = path.resolve(options.rootDir ?? process.cwd());
  const target = options.outDir ? path.resolve(projectRoot, options.outDir) : projectRoot;
  return runPluginAudit(target, projectRoot, options, {
    ignoreNoHtml: true,
    onNoHtml: (message) => process.stderr.write(`shipcard: nothing was checked. ${message}\n`),
  });
}

export {
  auditNextBuild as shipcardNext,
  ShipcardGateError,
  type PluginAuditOutcome,
  type ShipcardPluginOptions,
};
export default auditNextBuild;
