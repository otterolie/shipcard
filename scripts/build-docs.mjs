// Regenerates docs/warning-codes.md from the code catalogue in src/codes.ts.
// Run with `npm run docs` (it builds first).
import { writeFileSync } from "node:fs";
import { renderCodesMarkdown } from "../dist/codes.js";

writeFileSync(new URL("../docs/warning-codes.md", import.meta.url), renderCodesMarkdown());
console.log("Wrote docs/warning-codes.md");
