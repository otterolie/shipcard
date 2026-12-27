import type { ConfigOverride } from "../types.js";
import { isIgnoredPath } from "./glob.js";

/** Warning codes that config `overrides` suppress for a page, given every form of its path. */
export function suppressedCodes(paths: string[], overrides: ConfigOverride[] | undefined): Set<string> {
  const codes = new Set<string>();
  for (const rule of overrides ?? []) {
    if (!rule.suppress?.length || !paths.some((p) => isIgnoredPath(p, rule.files))) continue;
    for (const code of rule.suppress) codes.add(code);
  }
  return codes;
}
