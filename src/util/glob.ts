import path from "node:path";

export function matchesGlob(logicalPath: string, rawPattern: string): boolean {
  const normPath = "/" + logicalPath.replace(/\\/g, "/").replace(/^\/+/, "");
  const pattern = rawPattern.trim().replace(/\\/g, "/").replace(/^\.\//, "");
  if (!pattern) return false;

  if (!pattern.includes("/")) {
    const base = path.posix.basename(normPath);
    return globToRegExp(pattern).test(base);
  }

  const normPattern = "/" + pattern.replace(/^\/+/, "");
  return globToRegExp(normPattern).test(normPath);
}

export function isIgnoredPath(logicalPath: string, patterns?: string[]): boolean {
  if (!patterns || patterns.length === 0) return false;
  return patterns.some((p) => matchesGlob(logicalPath, p));
}

const REGEX_CACHE = new Map<string, RegExp>();
const MAX_CACHE_ENTRIES = 500;

function globToRegExp(rawGlob: string): RegExp {
  // Collapse redundant wildcards (e.g. `/**/**/` or `***`) to prevent catastrophic backtracking.
  const glob = rawGlob
    .replace(/\*{3,}/g, "**")
    .replace(/(?:\*\*\/){2,}/g, "**/")
    .replace(/(?:\/\*\*){2,}/g, "/**");

  const cached = REGEX_CACHE.get(glob);
  if (cached) return cached;

  let out = "^";
  for (let i = 0; i < glob.length; i++) {
    const ch = glob[i];
    if (ch === "*") {
      if (glob[i + 1] === "*") {
        if (glob[i + 2] === "/") {
          out += "(?:.*/)?";
          i += 2;
        } else {
          out += ".*";
          i += 1;
        }
      } else {
        out += "[^/]*";
      }
    } else if (ch === "?") {
      out += "[^/]";
    } else if (/[.+^${}()|[\]\\]/.test(ch)) {
      out += "\\" + ch;
    } else {
      out += ch;
    }
  }
  out += "$";
  const re = new RegExp(out);
  if (REGEX_CACHE.size >= MAX_CACHE_ENTRIES) {
    const oldest = REGEX_CACHE.keys().next().value;
    if (oldest !== undefined) REGEX_CACHE.delete(oldest);
  }
  REGEX_CACHE.set(glob, re);
  return re;
}
