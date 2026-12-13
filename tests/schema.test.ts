import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { audit, toBriefReport, toJsonReport } from "../src/index.js";
import { cleanupTempDirs, GOOD_PNG, makeTempDir } from "./helpers.js";

afterEach(cleanupTempDirs);

type Schema = Record<string, unknown>;

function validateAgainstSchema(
  value: unknown,
  schema: Schema,
  root: Schema,
  at = "$",
): string[] {
  const errors: string[] = [];
  if (typeof schema.$ref === "string" && schema.$ref.startsWith("#/$defs/")) {
    const defName = schema.$ref.slice("#/$defs/".length);
    const defs = (root.$defs ?? {}) as Record<string, Schema>;
    return validateAgainstSchema(value, defs[defName] ?? {}, root, at);
  }

  if (schema.const !== undefined && value !== schema.const) {
    errors.push(`${at}: expected const ${JSON.stringify(schema.const)}, got ${JSON.stringify(value)}`);
  }

  if (Array.isArray(schema.enum) && !schema.enum.includes(value)) {
    errors.push(`${at}: expected one of ${JSON.stringify(schema.enum)}, got ${JSON.stringify(value)}`);
  }

  if (schema.type !== undefined) {
    const allowed = Array.isArray(schema.type) ? schema.type : [schema.type];
    const actual =
      value === null
        ? "null"
        : Array.isArray(value)
          ? "array"
          : typeof value === "number" && Number.isInteger(value)
            ? "integer"
            : typeof value;
    const ok = allowed.some((t) => t === actual || (t === "number" && actual === "integer"));
    if (!ok) {
      errors.push(`${at}: expected type ${allowed.join("|")}, got ${actual}`);
      return errors;
    }
  }

  if (typeof value === "number") {
    if (typeof schema.minimum === "number" && value < schema.minimum) {
      errors.push(`${at}: ${value} < minimum ${schema.minimum}`);
    }
    if (typeof schema.maximum === "number" && value > schema.maximum) {
      errors.push(`${at}: ${value} > maximum ${schema.maximum}`);
    }
  }

  if (Array.isArray(value)) {
    if (typeof schema.minItems === "number" && value.length < schema.minItems) {
      errors.push(`${at}: length ${value.length} < minItems ${schema.minItems}`);
    }
    if (schema.items && typeof schema.items === "object") {
      value.forEach((item, i) => {
        errors.push(...validateAgainstSchema(item, schema.items as Schema, root, `${at}[${i}]`));
      });
    }
  }

  if (value && typeof value === "object" && !Array.isArray(value)) {
    const rec = value as Record<string, unknown>;
    const props = (schema.properties ?? {}) as Record<string, Schema>;
    if (Array.isArray(schema.required)) {
      for (const req of schema.required as string[]) {
        if (!(req in rec)) errors.push(`${at}: missing required property "${req}"`);
      }
    }
    for (const [k, v] of Object.entries(rec)) {
      if (k in props) {
        errors.push(...validateAgainstSchema(v, props[k], root, `${at}.${k}`));
      } else if (schema.additionalProperties === false) {
        errors.push(`${at}: unexpected property "${k}"`);
      }
    }
  }

  return errors;
}

describe("published JSON schemas", () => {
  it("ships schema/ in package.json and validates real report, brief, and config payloads", async () => {
    const pkg = JSON.parse(fs.readFileSync("package.json", "utf8")) as { files: string[] };
    expect(pkg.files).toContain("schema");

    const reportSchema = JSON.parse(fs.readFileSync("schema/report.schema.json", "utf8")) as Schema;
    const briefSchema = JSON.parse(fs.readFileSync("schema/brief.schema.json", "utf8")) as Schema;
    const configSchema = JSON.parse(fs.readFileSync("schema/config.schema.json", "utf8")) as Schema;

    const dir = await makeTempDir("shipcard-schema-");
    await fsp.writeFile(path.join(dir, "og.png"), GOOD_PNG);
    await fsp.writeFile(
      path.join(dir, "index.html"),
      `<!doctype html><html lang="en"><head>
        <title>Schema Test Page | Acme</title>
        <meta property="og:title" content="Schema Test Page | Acme" />
        <meta property="og:image" content="https://acme.example/og.png" />
      </head><body></body></html>`,
    );
    await fsp.writeFile(
      path.join(dir, "404.html"),
      `<!doctype html><html lang="en"><head><title>404</title><meta name="robots" content="noindex" /></head></html>`,
    );

    const report = await audit(dir, { offline: true });
    const fullJson = toJsonReport(report);
    const briefJson = toBriefReport(report);

    expect(validateAgainstSchema(fullJson, reportSchema, reportSchema)).toEqual([]);
    expect(validateAgainstSchema(briefJson, briefSchema, briefSchema)).toEqual([]);

    const sampleConfig = {
      $schema: "./schema/config.schema.json",
      target: "./dist",
      siteUrl: "https://acme.example",
      ignore: ["404.html"],
      failOn: "fail",
      failBelow: 85,
      offline: true,
      platforms: { skip: ["mastodon"], require: ["pinterest"] },
      overrides: [{ files: ["/legal/**"], suppress: ["jsonld-missing"] }],
    };
    expect(validateAgainstSchema(sampleConfig, configSchema, configSchema)).toEqual([]);
    expect(
      validateAgainstSchema({ ...sampleConfig, unknownKey: 1 }, configSchema, configSchema).length,
    ).toBeGreaterThan(0);
  });
});
