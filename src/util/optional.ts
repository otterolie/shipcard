import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";

/**
 * Load a package that shipcard does not always bring along. `npx` runs shipcard from its own cache, where a
 * package installed in the user's project cannot be seen, so look in the current project as well.
 */
export async function importOptional<T>(name: string, projectDir = process.cwd()): Promise<T> {
  try {
    return (await import(name)) as T;
  } catch (err) {
    let entry: string;
    try {
      entry = createRequire(path.join(projectDir, "package.json")).resolve(name);
    } catch {
      throw err;
    }
    return (await import(pathToFileURL(entry).href)) as T;
  }
}
