import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { CODES, renderCodesMarkdown } from "../src/codes.js";

// Codes built from a template at the call site, e.g. `${codePrefix}-localhost`.
const TEMPLATED = /^(og-url|canonical)-(localhost|relative)$|^platform-missing-/;

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? sourceFiles(full) : full.endsWith(".ts") ? [full] : [];
  });
}

describe("warning code catalogue", () => {
  it("matches docs/warning-codes.md (run `npm run docs` after changing src/codes.ts)", () => {
    const docs = fs.readFileSync(path.resolve("docs/warning-codes.md"), "utf8");
    expect(docs).toBe(renderCodesMarkdown());
  });

  it("only lists codes the source actually emits", () => {
    const source = sourceFiles(path.resolve("src"))
      .filter((f) => !f.endsWith(`${path.sep}codes.ts`))
      .map((f) => fs.readFileSync(f, "utf8"))
      .join("\n");
    const unused = Object.keys(CODES).filter(
      (code) => !TEMPLATED.test(code) && !source.includes(`"${code}"`),
    );
    expect(unused).toEqual([]);
  });

  it("gives every code a meaning and a fix", () => {
    for (const [code, info] of Object.entries(CODES)) {
      expect(info.about.length, code).toBeGreaterThan(10);
      expect(info.fix.length, code).toBeGreaterThan(10);
    }
  });
});
