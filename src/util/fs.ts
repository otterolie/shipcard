import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";

export const SKIP_DIR_NAMES = new Set([
  "node_modules",
  ".git",
  ".svn",
  ".hg",
  "coverage",
  ".venv",
  ".cache",
  ".turbo",
  ".next",
  ".nuxt",
  ".vercel",
  ".output",
  "storybook-static",
]);

const ELSEWHERE_SEARCH_MAX_DIRS = 4000;

/**
 * Bounded BFS for `relativePath` anywhere under `searchRoot` (skipping `skipDir`).
 * Helps distinguish a missing asset from scanning the wrong build output folder.
 */
export async function findFileElsewhere(
  searchRoot: string,
  relativePath: string,
  skipDir?: string,
): Promise<string | null> {
  const queue: string[] = [searchRoot];
  let head = 0;

  while (head < queue.length && head < ELSEWHERE_SEARCH_MAX_DIRS) {
    const dir = queue[head++]!;

    if (dir !== skipDir) {
      const candidate = path.join(dir, relativePath);
      if (isInsideDir(searchRoot, candidate)) {
        try {
          const st = await fsp.stat(candidate);
          if (st.isFile()) return candidate;
        } catch {
          // keep looking
        }
      }
    }

    let entries;
    try {
      entries = await fsp.readdir(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.isDirectory() || SKIP_DIR_NAMES.has(entry.name)) continue;
      queue.push(path.join(dir, entry.name));
    }
  }

  return null;
}

export function isInsideDir(baseDir: string, candidate: string): boolean {
  const absBase = path.resolve(baseDir);
  const absCandidate = path.resolve(candidate);
  if (!isLexicallyInside(absBase, absCandidate)) return false;

  // Verify symlinks do not escape baseDir when paths exist on disk.
  try {
    const realBase = fs.realpathSync(absBase);
    const realCandidate = fs.realpathSync(absCandidate);
    return isLexicallyInside(realBase, realCandidate);
  } catch {
    return true;
  }
}

function isLexicallyInside(absBase: string, absCandidate: string): boolean {
  const rel = path.relative(absBase, absCandidate);
  return rel === "" || (rel !== ".." && !rel.startsWith(".." + path.sep) && !path.isAbsolute(rel));
}

/** Name and description from a folder's package.json, or null when it is missing or invalid. */
export async function readPackageMeta(dir: string): Promise<{ name?: string; description?: string } | null> {
  const raw = await fsp.readFile(path.join(dir, "package.json"), "utf8").catch(() => null);
  if (!raw) return null;
  try {
    const pkg = JSON.parse(raw) as Record<string, unknown>;
    return {
      name: typeof pkg.name === "string" ? pkg.name : undefined,
      description: typeof pkg.description === "string" ? pkg.description : undefined,
    };
  } catch {
    return null;
  }
}
