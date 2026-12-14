import fsp from "node:fs/promises";
import path from "node:path";
import readline from "node:readline";
import { compareReports, evaluateBaseline, renderDiffSummary } from "../audit/compare.js";
import { CODES, type WarningCode } from "../codes.js";
import { loadConfig, type LoadedConfig } from "../config/load.js";
import { audit } from "../index.js";
import { validateImage } from "../image/validate.js";
import {
  MAX_IMAGE_BYTES,
  RECOMMENDED_IMAGE_HEIGHT,
  RECOMMENDED_IMAGE_WIDTH,
} from "../limits.js";
import { toBriefReport } from "../render/json.js";
import { describeFetchError } from "../util/http.js";
import { isHttpUrl } from "../util/url.js";
import { VERSION } from "../version.js";

// Stdio JSON-RPC 2.0 MCP server (`shipcard mcp`). Kept dependency-free so
// shipcard stays small; every tool returns compact JSON shaped for coding agents.

const SUPPORTED_PROTOCOLS = new Set(["2024-11-05", "2025-03-26", "2025-06-18"]);

export type JsonRpcRequest = {
  jsonrpc?: string;
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
};

export type JsonRpcResponse = {
  jsonrpc: "2.0";
  id: string | number | null;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
};

export const MCP_TOOLS = [
  {
    name: "audit_site",
    description:
      "Check why links to a local website show no image, a cropped thumbnail, or the wrong title when shared, and whether search engines and AI assistants can read it. Audits a build folder, project root, or HTML file and returns grouped fixes, detected framework source files, and failing pages.",
    annotations: { readOnlyHint: true, openWorldHint: false },
    inputSchema: {
      type: "object",
      properties: {
        target: {
          type: "string",
          description: "Folder or .html file to audit (default: '.'). Finds dist/, out/, build/, public/, and .output/ automatically.",
        },
        offline: {
          type: "boolean",
          description: "Check local files only without fetching remote images (default: true).",
        },
        siteUrl: {
          type: "string",
          description: "Production site URL (e.g. https://acme.dev) used when filling in suggested canonical and og:image URLs.",
        },
        failuresOnly: {
          type: "boolean",
          description: "Leave passing pages out of pages[] to keep the response small (default: true).",
        },
        ignore: {
          type: "array",
          items: { type: "string" },
          description: "Glob patterns to skip, e.g. ['404.html', '/admin/**'].",
        },
        maxPages: {
          type: "integer",
          description: "Cap the number of pages scanned on large sites.",
        },
        discovery: {
          type: "boolean",
          description: "Check robots.txt, sitemap, llms.txt, meta robots, and JSON-LD (default: true).",
        },
        baselinePath: {
          type: "string",
          description: "Optional saved baseline JSON report to compare against (reports new issues and score regressions).",
        },
        configPath: {
          type: "string",
          description: "Optional path to shipcard.config.json (auto-loaded from the project folder when present).",
        },
      },
    },
  },
  {
    name: "audit_url",
    description:
      "Audit a live webpage, XML sitemap, or local dev server (such as http://localhost:3000 with siteUrl) for Open Graph / X social cards and AI/search discoverability.",
    annotations: { readOnlyHint: true, openWorldHint: true },
    inputSchema: {
      type: "object",
      required: ["url"],
      properties: {
        url: {
          type: "string",
          description: "HTTP(S) page URL or sitemap.xml URL to audit.",
        },
        siteUrl: {
          type: "string",
          description: "Production origin (e.g. https://acme.dev) when auditing a local dev server like http://localhost:3000.",
        },
        sitemap: {
          type: "boolean",
          description: "Treat the URL as an XML sitemap even if it does not end in .xml.",
        },
        maxPages: {
          type: "integer",
          description: "Maximum pages to fetch from a sitemap (default: 50).",
        },
        failuresOnly: {
          type: "boolean",
          description: "Leave passing pages out of pages[] (default: true for sitemaps, false for single URLs).",
        },
        discovery: {
          type: "boolean",
          description: "Check robots.txt, sitemap, llms.txt, meta robots, and JSON-LD (default: true).",
        },
        timeoutMs: {
          type: "integer",
          description: "Network timeout in milliseconds.",
        },
        baselinePath: {
          type: "string",
          description: "Optional saved baseline JSON report to compare against (reports new issues and score regressions).",
        },
      },
    },
  },
  {
    name: "check_image",
    description:
      "Check a single local image file or remote URL as an og:image asset before or after editing: verifies format (PNG/JPEG/WebP), size (>=1200x630), ~1.91:1 aspect ratio, 5 MB limit, and 600 KB WhatsApp limit.",
    annotations: { readOnlyHint: true, openWorldHint: true },
    inputSchema: {
      type: "object",
      required: ["source"],
      properties: {
        source: {
          type: "string",
          description: "Local file path (e.g. public/og.png) or https:// image URL.",
        },
        timeoutMs: {
          type: "integer",
          description: "Network timeout in milliseconds for remote images.",
        },
      },
    },
  },
  {
    name: "explain_code",
    description:
      "Look up the meaning, severity, and concrete fix for any shipcard warning code, or search all warning codes.",
    annotations: { readOnlyHint: true, openWorldHint: false },
    inputSchema: {
      type: "object",
      properties: {
        code: {
          type: "string",
          description: "Warning code (e.g. 'og-image-too-small') or search term. Omit to list every code.",
        },
      },
    },
  },
  {
    name: "compare_reports",
    description:
      "Diff two saved shipcard JSON/brief reports (before and after editing) to verify score gain, fixed issues, and zero regressions.",
    annotations: { readOnlyHint: true, openWorldHint: false },
    inputSchema: {
      type: "object",
      required: ["beforePath", "afterPath"],
      properties: {
        beforePath: { type: "string", description: "Path to the earlier JSON/brief report file." },
        afterPath: { type: "string", description: "Path to the newer JSON/brief report file." },
      },
    },
  },
] as const;

/** Handle a single JSON-RPC 2.0 MCP message. Returns null for notifications. */
export async function handleMcpMessage(msg: JsonRpcRequest): Promise<JsonRpcResponse | null> {
  const isNotification = msg.id === undefined;

  if (msg.method === "notifications/initialized" || msg.method === "notifications/cancelled") {
    return null;
  }

  const id = msg.id ?? null;

  try {
    if (msg.method === "initialize") {
      const requested = typeof msg.params?.protocolVersion === "string" ? msg.params.protocolVersion : "2024-11-05";
      const protocolVersion = SUPPORTED_PROTOCOLS.has(requested) ? requested : "2024-11-05";
      return {
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion,
          capabilities: { tools: {} },
          serverInfo: { name: "shipcard", version: VERSION },
          instructions:
            "When a link preview looks wrong (missing image, wrong title, text-only card) or before shipping a website, call audit_site on the build folder or audit_url on a local dev server/live site. Work down actions[] first, edit the sourceFiles listed for the framework (never built HTML that gets overwritten), replace all bracketed placeholders with real copy and production https:// URLs, verify new OG images with check_image, and ask the user before unblocking robots.txt or removing noindex.",
        },
      };
    }

    if (msg.method === "ping") {
      return { jsonrpc: "2.0", id, result: {} };
    }

    if (msg.method === "tools/list") {
      return { jsonrpc: "2.0", id, result: { tools: MCP_TOOLS } };
    }

    if (msg.method === "tools/call") {
      const name = typeof msg.params?.name === "string" ? msg.params.name : "";
      const args = (msg.params?.arguments ?? {}) as Record<string, unknown>;
      const result = await callTool(name, args);
      return { jsonrpc: "2.0", id, result };
    }

    if (isNotification) return null;
    return {
      jsonrpc: "2.0",
      id,
      error: { code: -32601, message: `Method not found: ${msg.method}` },
    };
  } catch (err) {
    if (isNotification) return null;
    return {
      jsonrpc: "2.0",
      id,
      error: { code: -32603, message: describeFetchError(err) },
    };
  }
}

async function callTool(
  name: string,
  args: Record<string, unknown>,
): Promise<{ content: Array<{ type: "text"; text: string }>; isError?: boolean }> {
  const ok = (data: unknown) => ({
    content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
  });
  const fail = (message: string) => ({
    content: [{ type: "text" as const, text: JSON.stringify({ error: message }) }],
    isError: true,
  });

  try {
    switch (name) {
      case "audit_site": {
        const rawTarget = typeof args.target === "string" && args.target.trim() ? args.target : undefined;
        const configPath = typeof args.configPath === "string" && args.configPath.trim() ? args.configPath : undefined;
        const loaded = await loadProjectConfig(rawTarget ?? ".", configPath);
        const cfg = loaded?.config;
        const cfgDir = loaded ? path.dirname(loaded.source.replace(/#shipcard$/, "")) : process.cwd();

        const target = rawTarget ?? (cfg?.target ? path.resolve(cfgDir, cfg.target) : ".");
        const offline = typeof args.offline === "boolean" ? args.offline : (cfg?.offline ?? true);
        const failuresOnly = typeof args.failuresOnly === "boolean" ? args.failuresOnly : (cfg?.failuresOnly ?? true);
        const siteUrl = typeof args.siteUrl === "string" ? args.siteUrl : cfg?.siteUrl;
        const ignore = Array.isArray(args.ignore)
          ? args.ignore.filter((v): v is string => typeof v === "string")
          : cfg?.ignore;
        const maxPages =
          typeof args.maxPages === "number" && args.maxPages > 0 ? args.maxPages : cfg?.maxPages;
        const discovery = typeof args.discovery === "boolean" ? args.discovery : (cfg?.discovery ?? true);

        const report = await audit(target, {
          offline,
          siteUrl,
          ignore,
          maxPages,
          concurrency: cfg?.concurrency,
          discovery,
          validateImages: cfg?.images,
          includeRedirects: cfg?.includeRedirects,
          platforms: cfg?.platforms,
          overrides: cfg?.overrides,
        });
        const brief = toBriefReport(report, { failuresOnly, siteUrl });
        if (typeof args.baselinePath === "string" && args.baselinePath.trim()) {
          const prevRaw = await fsp.readFile(path.resolve(args.baselinePath), "utf8");
          const baseline = evaluateBaseline(JSON.parse(prevRaw), report);
          return ok({ ...brief, baseline });
        }
        return ok(brief);
      }

      case "audit_url": {
        const url = typeof args.url === "string" ? args.url.trim() : "";
        if (!url || !isHttpUrl(url)) return fail("url must be an http:// or https:// URL.");
        const siteUrl = typeof args.siteUrl === "string" ? args.siteUrl : undefined;
        const sitemap = typeof args.sitemap === "boolean" ? args.sitemap : undefined;
        const maxPages = typeof args.maxPages === "number" && args.maxPages > 0 ? args.maxPages : undefined;
        const discovery = typeof args.discovery === "boolean" ? args.discovery : true;
        const timeoutMs = typeof args.timeoutMs === "number" && args.timeoutMs > 0 ? args.timeoutMs : undefined;

        const report = await audit(url, { siteUrl, sitemap, maxPages, discovery, timeoutMs });
        const failuresOnly =
          typeof args.failuresOnly === "boolean"
            ? args.failuresOnly
            : report.target.type === "sitemap";
        const brief = toBriefReport(report, { failuresOnly, siteUrl });
        if (typeof args.baselinePath === "string" && args.baselinePath.trim()) {
          const prevRaw = await fsp.readFile(path.resolve(args.baselinePath), "utf8");
          const baseline = evaluateBaseline(JSON.parse(prevRaw), report);
          return ok({ ...brief, baseline });
        }
        return ok(brief);
      }

      case "check_image": {
        const source = typeof args.source === "string" ? args.source.trim() : "";
        if (!source) return fail("source is required (local file path or https:// URL).");
        const timeoutMs = typeof args.timeoutMs === "number" && args.timeoutMs > 0 ? args.timeoutMs : undefined;
        const resolved = isHttpUrl(source) ? source : path.resolve(source);
        const result = await validateImage(resolved, { timeoutMs });
        const meetsRecommended =
          result.found &&
          result.width !== null &&
          result.height !== null &&
          result.width >= RECOMMENDED_IMAGE_WIDTH &&
          result.height >= RECOMMENDED_IMAGE_HEIGHT &&
          result.format !== "svg" &&
          result.format !== "avif" &&
          (result.sizeBytes === null || result.sizeBytes <= MAX_IMAGE_BYTES);
        const whatsappSafe = result.sizeBytes !== null ? result.sizeBytes <= 600 * 1024 : null;
        return ok({
          ...result,
          meetsRecommended,
          whatsappSafe,
          recommended: {
            width: RECOMMENDED_IMAGE_WIDTH,
            height: RECOMMENDED_IMAGE_HEIGHT,
            aspectRatio: "1.91:1",
            formats: ["png", "jpeg", "webp"],
            maxBytes: MAX_IMAGE_BYTES,
            whatsappMaxBytes: 600 * 1024,
          },
        });
      }

      case "explain_code": {
        const query = typeof args.code === "string" ? args.code.trim() : "";
        if (query && query in CODES) {
          const info = CODES[query as WarningCode];
          return ok({ code: query, ...info });
        }
        const entries = Object.entries(CODES)
          .filter(([code, info]) =>
            !query ||
            code.toLowerCase().includes(query.toLowerCase()) ||
            info.about.toLowerCase().includes(query.toLowerCase()),
          )
          .map(([code, info]) => ({ code, ...info }));
        if (entries.length === 0) return fail(`Unknown warning code: "${query}".`);
        return ok({ count: entries.length, codes: entries });
      }

      case "compare_reports": {
        const beforePath = typeof args.beforePath === "string" ? args.beforePath : "";
        const afterPath = typeof args.afterPath === "string" ? args.afterPath : "";
        if (!beforePath || !afterPath) return fail("beforePath and afterPath are required.");
        const [beforeRaw, afterRaw] = await Promise.all([
          fsp.readFile(path.resolve(beforePath), "utf8"),
          fsp.readFile(path.resolve(afterPath), "utf8"),
        ]);
        const diff = compareReports(JSON.parse(beforeRaw), JSON.parse(afterRaw));
        return ok({ summary: renderDiffSummary(diff).trim(), diff });
      }

      default:
        return fail(`Unknown tool: ${name}`);
    }
  } catch (err) {
    return fail(describeFetchError(err));
  }
}

/** Look for shipcard.config.json or package.json#shipcard starting from the target folder up to its parent. */
async function loadProjectConfig(target: string, configPath?: string): Promise<LoadedConfig | null> {
  if (configPath) return loadConfig({ configPath });
  const abs = path.resolve(target);
  const st = await fsp.stat(abs).catch(() => null);
  const startDir = st?.isFile() ? path.dirname(abs) : abs;
  const candidates = [startDir, path.dirname(startDir)];
  for (const dir of candidates) {
    const found = await loadConfig({ cwd: dir });
    if (found) return found;
  }
  return null;
}

/** Run the MCP JSON-RPC 2.0 server over stdin/stdout until EOF. */
export async function runMcpServer(): Promise<number> {
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  for await (const line of rl) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    let parsed: JsonRpcRequest;
    try {
      parsed = JSON.parse(trimmed) as JsonRpcRequest;
    } catch {
      const errResp: JsonRpcResponse = {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32700, message: "Parse error" },
      };
      process.stdout.write(JSON.stringify(errResp) + "\n");
      continue;
    }
    const response = await handleMcpMessage(parsed);
    if (response) {
      process.stdout.write(JSON.stringify(response) + "\n");
    }
  }
  return 0;
}
