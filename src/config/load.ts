import fsp from "node:fs/promises";
import path from "node:path";
import { CODES, type WarningCode } from "../codes.js";
import {
  OUTPUT_FORMATS,
  PLATFORMS,
  type ConfigOverride,
  type OutputFormat,
  type Platform,
  type PlatformConfig,
} from "../types.js";
import { resolveBotUserAgent } from "../util/bots.js";
import { errorMessage } from "../util/http.js";

export const CONFIG_FILENAME = "shipcard.config.json";

const VALID_PLATFORMS = new Set<Platform>(PLATFORMS);
const VALID_FORMATS = new Set<OutputFormat>(OUTPUT_FORMATS);
export type ConfigFormat = OutputFormat;

export type ShipcardConfig = {
  $schema?: string;
  target?: string;
  siteUrl?: string;
  as?: string;
  ignore?: string[];
  failOn?: "warn" | "fail";
  failBelow?: number;
  timeout?: number;
  maxPages?: number;
  concurrency?: number;
  offline?: boolean;
  images?: boolean;
  discovery?: boolean;
  includeRedirects?: boolean;
  failuresOnly?: boolean;
  format?: ConfigFormat;
  baseline?: string;
  platforms?: PlatformConfig;
  overrides?: ConfigOverride[];
};

export type LoadedConfig = {
  config: ShipcardConfig;
  source: string;
  /** Directory containing the loaded config file (or package.json). */
  dir: string;
};

export class ConfigError extends Error {
  readonly key?: string;
  constructor(message: string, key?: string) {
    super(message);
    this.name = "ConfigError";
    this.key = key;
  }
}

const ALLOWED_KEYS = new Set<string>([
  "$schema",
  "target",
  "siteUrl",
  "as",
  "ignore",
  "failOn",
  "failBelow",
  "timeout",
  "maxPages",
  "concurrency",
  "offline",
  "images",
  "discovery",
  "includeRedirects",
  "failuresOnly",
  "format",
  "baseline",
  "platforms",
  "overrides",
]);

/**
 * Load shipcard config from an explicit file, or auto-discover `shipcard.config.json`
 * or the `"shipcard"` field in `package.json` inside `cwd`.
 */
export async function loadConfig(
  options: { cwd?: string; configPath?: string } = {},
): Promise<LoadedConfig | null> {
  const cwd = path.resolve(options.cwd ?? process.cwd());

  if (options.configPath) {
    const abs = path.resolve(cwd, options.configPath);
    let raw: string;
    try {
      raw = await fsp.readFile(abs, "utf8");
    } catch (err) {
      throw new ConfigError(`Could not read config file "${options.configPath}": ${errorMessage(err)}`);
    }
    const parsed = parseJson(raw, options.configPath);
    return { config: validateConfig(parsed, options.configPath), source: abs, dir: path.dirname(abs) };
  }

  const configFile = path.join(cwd, CONFIG_FILENAME);
  const configText = await fsp.readFile(configFile, "utf8").catch(() => null);
  if (configText !== null) {
    const parsed = parseJson(configText, CONFIG_FILENAME);
    return { config: validateConfig(parsed, CONFIG_FILENAME), source: configFile, dir: cwd };
  }

  const pkgFile = path.join(cwd, "package.json");
  const pkgText = await fsp.readFile(pkgFile, "utf8").catch(() => null);
  if (pkgText !== null) {
    let pkg: unknown;
    try {
      pkg = JSON.parse(pkgText);
    } catch {
      return null;
    }
    if (pkg && typeof pkg === "object" && "shipcard" in pkg && (pkg as Record<string, unknown>).shipcard !== undefined) {
      const section = (pkg as Record<string, unknown>).shipcard;
      return {
        config: validateConfig(section, 'package.json ("shipcard")'),
        source: `${pkgFile}#shipcard`,
        dir: cwd,
      };
    }
  }

  return null;
}

/** Validate a raw config object, throwing ConfigError naming the first invalid key. */
export function validateConfig(raw: unknown, source = CONFIG_FILENAME): ShipcardConfig {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new ConfigError(`Config in ${source} must be a JSON object.`);
  }

  const record = raw as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (!ALLOWED_KEYS.has(key)) {
      throw new ConfigError(
        `Unknown config key "${key}" in ${source}. Allowed keys: ${[...ALLOWED_KEYS].filter((k) => k !== "$schema").join(", ")}.`,
        key,
      );
    }
  }

  const out: ShipcardConfig = {};

  if (record.$schema !== undefined) {
    out.$schema = assertString(record.$schema, "$schema", source);
  }
  if (record.target !== undefined) {
    out.target = assertString(record.target, "target", source);
  }
  if (record.siteUrl !== undefined) {
    out.siteUrl = assertString(record.siteUrl, "siteUrl", source);
  }
  if (record.as !== undefined) {
    const bot = assertString(record.as, "as", source);
    try {
      resolveBotUserAgent(bot);
    } catch (err) {
      throw new ConfigError(
        `Invalid config key "as" in ${source}: ${errorMessage(err)}`,
        "as",
      );
    }
    out.as = bot.trim();
  }
  if (record.ignore !== undefined) {
    out.ignore = assertStringArray(record.ignore, "ignore", source);
  }
  if (record.failOn !== undefined) {
    const v = assertString(record.failOn, "failOn", source);
    if (v !== "warn" && v !== "fail") {
      throw new ConfigError(`Invalid config key "failOn" in ${source}: must be "warn" or "fail".`, "failOn");
    }
    out.failOn = v;
  }
  if (record.failBelow !== undefined) {
    if (typeof record.failBelow !== "number" || !Number.isFinite(record.failBelow) || record.failBelow < 0 || record.failBelow > 100) {
      throw new ConfigError(`Invalid config key "failBelow" in ${source}: must be a number between 0 and 100.`, "failBelow");
    }
    out.failBelow = record.failBelow;
  }
  if (record.timeout !== undefined) {
    out.timeout = assertPositiveInt(record.timeout, "timeout", source);
  }
  if (record.maxPages !== undefined) {
    out.maxPages = assertPositiveInt(record.maxPages, "maxPages", source);
  }
  if (record.concurrency !== undefined) {
    out.concurrency = assertPositiveInt(record.concurrency, "concurrency", source);
  }
  if (record.offline !== undefined) {
    out.offline = assertBoolean(record.offline, "offline", source);
  }
  if (record.images !== undefined) {
    out.images = assertBoolean(record.images, "images", source);
  }
  if (record.discovery !== undefined) {
    out.discovery = assertBoolean(record.discovery, "discovery", source);
  }
  if (record.includeRedirects !== undefined) {
    out.includeRedirects = assertBoolean(record.includeRedirects, "includeRedirects", source);
  }
  if (record.failuresOnly !== undefined) {
    out.failuresOnly = assertBoolean(record.failuresOnly, "failuresOnly", source);
  }
  if (record.format !== undefined) {
    const v = assertString(record.format, "format", source) as ConfigFormat;
    if (!VALID_FORMATS.has(v)) {
      throw new ConfigError(
        `Invalid config key "format" in ${source}: must be one of ${[...VALID_FORMATS].join(", ")}.`,
        "format",
      );
    }
    out.format = v;
  }
  if (record.baseline !== undefined) {
    out.baseline = assertString(record.baseline, "baseline", source);
  }
  if (record.platforms !== undefined) {
    out.platforms = validatePlatforms(record.platforms, source);
  }
  if (record.overrides !== undefined) {
    out.overrides = validateOverrides(record.overrides, source);
  }

  return out;
}

function validatePlatforms(raw: unknown, source: string): PlatformConfig {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new ConfigError(`Invalid config key "platforms" in ${source}: must be an object.`, "platforms");
  }
  const rec = raw as Record<string, unknown>;
  for (const key of Object.keys(rec)) {
    if (key !== "skip" && key !== "require") {
      throw new ConfigError(
        `Unknown config key "platforms.${key}" in ${source}. Allowed keys: skip, require.`,
        `platforms.${key}`,
      );
    }
  }
  const out: PlatformConfig = {};
  if (rec.skip !== undefined) out.skip = validatePlatformList(rec.skip, "platforms.skip", source);
  if (rec.require !== undefined) out.require = validatePlatformList(rec.require, "platforms.require", source);
  return out;
}

function validatePlatformList(raw: unknown, key: string, source: string): Platform[] {
  const arr = assertStringArray(raw, key, source);
  for (const p of arr) {
    if (!VALID_PLATFORMS.has(p as Platform)) {
      throw new ConfigError(
        `Invalid platform "${p}" in "${key}" (${source}). Valid: ${PLATFORMS.join(", ")}.`,
        key,
      );
    }
  }
  return arr as Platform[];
}

function validateOverrides(raw: unknown, source: string): ConfigOverride[] {
  if (!Array.isArray(raw)) {
    throw new ConfigError(`Invalid config key "overrides" in ${source}: must be an array.`, "overrides");
  }
  return raw.map((item, idx) => {
    const keyPath = `overrides[${idx}]`;
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw new ConfigError(`Invalid config key "${keyPath}" in ${source}: must be an object.`, keyPath);
    }
    const rec = item as Record<string, unknown>;
    for (const key of Object.keys(rec)) {
      if (key !== "files" && key !== "suppress") {
        throw new ConfigError(
          `Unknown config key "${keyPath}.${key}" in ${source}. Allowed keys: files, suppress.`,
          `${keyPath}.${key}`,
        );
      }
    }
    const files = assertStringArray(rec.files, `${keyPath}.files`, source);
    if (files.length === 0) {
      throw new ConfigError(`Invalid config key "${keyPath}.files" in ${source}: must not be empty.`, `${keyPath}.files`);
    }
    const entry: ConfigOverride = { files };
    if (rec.suppress !== undefined) {
      const codes = assertStringArray(rec.suppress, `${keyPath}.suppress`, source);
      for (const code of codes) {
        if (!(code in CODES)) {
          throw new ConfigError(
            `Unknown warning code "${code}" in "${keyPath}.suppress" (${source}).`,
            `${keyPath}.suppress`,
          );
        }
      }
      entry.suppress = codes as WarningCode[];
    }
    return entry;
  });
}

function parseJson(raw: string, source: string): unknown {
  try {
    return JSON.parse(raw);
  } catch (err) {
    throw new ConfigError(`Invalid JSON in ${source}: ${errorMessage(err)}`);
  }
}

function assertString(v: unknown, key: string, source: string): string {
  if (typeof v !== "string") {
    throw new ConfigError(`Invalid config key "${key}" in ${source}: must be a string.`, key);
  }
  return v;
}

function assertBoolean(v: unknown, key: string, source: string): boolean {
  if (typeof v !== "boolean") {
    throw new ConfigError(`Invalid config key "${key}" in ${source}: must be a boolean.`, key);
  }
  return v;
}

function assertPositiveInt(v: unknown, key: string, source: string): number {
  if (typeof v !== "number" || !Number.isInteger(v) || v <= 0) {
    throw new ConfigError(`Invalid config key "${key}" in ${source}: must be a positive integer.`, key);
  }
  return v;
}

function assertStringArray(v: unknown, key: string, source: string): string[] {
  if (!Array.isArray(v) || !v.every((item) => typeof item === "string")) {
    throw new ConfigError(`Invalid config key "${key}" in ${source}: must be an array of strings.`, key);
  }
  return v as string[];
}
