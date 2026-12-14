// Regenerates docs/warning-codes.md and syncs warningCode enum in schema/config.schema.json
// from the code catalogue in src/codes.ts. Run with `npm run docs` (it builds first).
import { readFileSync, writeFileSync } from "node:fs";
import { CODES, renderCodesMarkdown } from "../dist/codes.js";

writeFileSync(new URL("../docs/warning-codes.md", import.meta.url), renderCodesMarkdown());

const configSchemaUrl = new URL("../schema/config.schema.json", import.meta.url);
const configSchema = JSON.parse(readFileSync(configSchemaUrl, "utf8"));
configSchema.$defs = {
  ...configSchema.$defs,
  warningCode: {
    type: "string",
    enum: Object.keys(CODES),
  },
};
if (configSchema.properties?.overrides?.items?.properties?.suppress) {
  configSchema.properties.overrides.items.properties.suppress.items = {
    $ref: "#/$defs/warningCode",
  };
}
writeFileSync(configSchemaUrl, JSON.stringify(configSchema, null, 2) + "\n");

console.log("Wrote docs/warning-codes.md and synced schema/config.schema.json");
