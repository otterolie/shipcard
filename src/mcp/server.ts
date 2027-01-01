import fsp from "node:fs/promises";
import path from "node:path";
import readline from "node:readline";
import { compareReports, evaluateBaseline, renderDiffSummary } from "../audit/compare.js";
import { GOLD_CODES } from "../audit/gold.js";
import { audit } from "../audit/index.js";
import { lookupCode } from "../codes.js";
import { loadConfig, type LoadedConfig } from "../config/load.js";
import { candidateRoots } from "../frameworks/detect.js";
import { generateLlmsTxt } from "../generators/llms.js";
import { generateOgImage, OG_THEMES, type OgTheme } from "../generators/og-image.js";
import { assessImage } from "../image/validate.js";
import { toBriefReport, type BriefReport } from "../render/json.js";
import type { AuditReport } from "../types.js";
import { describeFetchError } from "../util/http.js";
import { isHttpUrl } from "../util/url.js";
import { VERSION } from "../version.js";
import { argumentProblem, type InputSchema } from "./args.js";
import { truncateLists } from "./truncate.js";

// Stdio JSON-RPC 2.0 MCP server (`shipcard mcp`). Kept dependency-free so
// shipcard stays small; every tool returns compact JSON shaped for coding agents.

const LATEST_PROTOCOL = "2025-11-25";
const SUPPORTED_PROTOCOLS = new Set(["2024-11-05", "2025-03-26", "2025-06-18", LATEST_PROTOCOL]);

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
      "Audit a live webpage, XML sitemap, or local dev server (such as http://localhost:3000 with siteUrl) for link preview problems, and for robots.txt rules and tags that keep search engines or AI assistants out.",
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
        as: {
          type: "string",
          description: "Optional crawler preset (e.g. 'linkedin', 'facebook', 'x', 'slack', 'openai', 'claude') or custom User-Agent string to simulate bot fetches.",
        },
        baselinePath: {
          type: "string",
          description: "Optional saved baseline JSON report to compare against (reports new issues and score regressions).",
        },
        configPath: {
          type: "string",
          description: "Optional path to shipcard.config.json (auto-loaded from the current directory when present).",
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
      "Explain a shipcard warning code and how to fix it, or search all codes.",
    annotations: { readOnlyHint: true, openWorldHint: false },
    inputSchema: {
      type: "object",
      properties: {
        code: {
          type: "string",
          description: "Warning code (e.g. 'og-image-too-small'), 'gold', or search term. Omit to list every code.",
        },
      },
    },
  },
  {
    name: "compare_reports",
    description:
      "Diff two saved shipcard JSON/brief reports (before and after editing) to see the score change, what was fixed and what is new.",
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
  {
    name: "generate_og_image",
    description:
      "Generate a 1200x630 PNG (or SVG) Open Graph image into the project's static directory (public/og.png, static/og.png, or Next.js app/opengraph-image.png), verify it with check_image, and return the meta tags to add.",
    annotations: { readOnlyHint: false, openWorldHint: false },
    inputSchema: {
      type: "object",
      properties: {
        target: { type: "string", description: "Project or build folder (default: '.')." },
        title: { type: "string", description: "Headline shown on the card (auto-inferred from homepage/package.json when omitted)." },
        subtitle: { type: "string", description: "Optional subtitle/description line." },
        site: { type: "string", description: "Domain or brand label shown in the header/footer (e.g. 'acme.dev')." },
        eyebrow: { type: "string", description: "Optional short badge text in the top-right corner." },
        siteUrl: { type: "string", description: "Production site URL used in the returned meta tag snippet." },
        theme: { type: "string", enum: [...OG_THEMES], description: "Card theme: 'dark' (default), 'light', or 'gradient'." },
        accent: { type: "string", description: "Hex accent color (e.g. '#6366f1')." },
        logo: { type: "string", description: "Optional local path to a PNG/JPEG/WebP/SVG logo to embed." },
        format: { type: "string", enum: ["png", "svg"], description: "Output format (default: 'png')." },
        output: { type: "string", description: "Optional explicit output file path." },
        force: { type: "boolean", description: "Overwrite an existing image file (default: false)." },
        dryRun: { type: "boolean", description: "Preview target path and snippet without writing to disk." },
      },
    },
  },
  {
    name: "generate_llms_txt",
    description:
      "Generate a valid /llms.txt (per llmstxt.org) from a local project/build folder or sitemap URL, grouped into Markdown sections with titles and descriptions.",
    annotations: { readOnlyHint: false, openWorldHint: false },
    inputSchema: {
      type: "object",
      properties: {
        target: { type: "string", description: "Project folder, build folder, or sitemap URL (default: '.')." },
        siteUrl: { type: "string", description: "Production site origin (e.g. 'https://acme.dev')." },
        title: { type: "string", description: "Override top-level # title." },
        summary: { type: "string", description: "Override > summary line." },
        output: { type: "string", description: "Optional explicit output path (defaults to public/llms.txt or <target>/llms.txt)." },
        force: { type: "boolean", description: "Overwrite an existing llms.txt (default: false)." },
        dryRun: { type: "boolean", description: "Return generated Markdown without writing to disk." },
      },
    },
  },
] as const;

/** Handle a single JSON-RPC 2.0 MCP message. Returns null for notifications. */
export async function handleMcpMessage(msg: JsonRpcRequest): Promise<JsonRpcResponse | null> {
  const isNotification = msg.id === undefined;
  if (isNotification) return null;

  const id = msg.id ?? null;

  try {
    if (msg.method === "initialize") {
      const requested = typeof msg.params?.protocolVersion === "string" ? msg.params.protocolVersion : LATEST_PROTOCOL;
      const protocolVersion = SUPPORTED_PROTOCOLS.has(requested) ? requested : LATEST_PROTOCOL;
      return {
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion,
          capabilities: { tools: {} },
          serverInfo: { name: "shipcard", version: VERSION },
          instructions:
            "When a link preview looks wrong (missing image, wrong title, text-only card) or before shipping a website, call audit_site on the build folder or audit_url on a local dev server/live site. Work down actions[] first (when truncated is present, long lists were cut: fix what is shown, then audit again), edit the sourceFiles listed for the framework (never built HTML that gets overwritten), replace all bracketed placeholders with real copy and production https:// URLs, call generate_og_image when the site needs a 1200x630 og:image or generate_llms_txt when /llms.txt is missing, verify custom OG images with check_image, at 100 points fix the codes in summary.gold.missing to reach Gold (image alt text, structured data, a sitemap and an open robots.txt), and ask the user before unblocking robots.txt or removing noindex.",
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
      const rawArgs = msg.params?.arguments;
      if (rawArgs !== undefined && (typeof rawArgs !== "object" || rawArgs === null || Array.isArray(rawArgs))) {
        return {
          jsonrpc: "2.0",
          id,
          error: { code: -32602, message: "Invalid params: arguments must be a JSON object." },
        };
      }
      const args = (rawArgs ?? {}) as Record<string, unknown>;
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
    content: [{ type: "text" as const, text: JSON.stringify(data) }],
  });
  const fail = (message: string) => ({
    content: [{ type: "text" as const, text: JSON.stringify({ error: message }) }],
    isError: true,
  });

  const tool = MCP_TOOLS.find((t) => t.name === name);
  if (!tool) return fail(`Unknown tool: ${name}. Available tools: ${MCP_TOOLS.map((t) => t.name).join(", ")}.`);
  const problem = argumentProblem(args, tool.inputSchema as InputSchema);
  if (problem) return fail(problem);

  try {
    switch (name) {
      case "audit_site": {
        const rawTarget = typeof args.target === "string" && args.target.trim() ? args.target.trim() : undefined;
        const configPath = typeof args.configPath === "string" && args.configPath.trim() ? args.configPath.trim() : undefined;
        const loaded = await loadProjectConfig(rawTarget ?? ".", configPath);
        const cfg = loaded?.config;
        const cfgDir = loaded?.dir ?? process.cwd();

        const resolveCfgTarget = (t: string): string =>
          t === "-" || isHttpUrl(t) || path.isAbsolute(t) ? t : path.resolve(cfgDir, t);

        const target =
          rawTarget && rawTarget !== "."
            ? rawTarget
            : cfg?.target
              ? resolveCfgTarget(cfg.target)
              : (rawTarget ?? ".");
        const offline = typeof args.offline === "boolean" ? args.offline : (cfg?.offline ?? true);
        const failuresOnly = typeof args.failuresOnly === "boolean" ? args.failuresOnly : (cfg?.failuresOnly ?? true);
        const siteUrl = typeof args.siteUrl === "string" ? args.siteUrl : cfg?.siteUrl;
        const ignore = Array.isArray(args.ignore)
          ? args.ignore.filter((v): v is string => typeof v === "string")
          : cfg?.ignore;
        const maxPages =
          typeof args.maxPages === "number" && args.maxPages > 0 ? args.maxPages : cfg?.maxPages;
        const discovery = typeof args.discovery === "boolean" ? args.discovery : (cfg?.discovery ?? true);
        const baselinePath =
          typeof args.baselinePath === "string" && args.baselinePath.trim()
            ? args.baselinePath
            : cfg?.baseline
              ? path.resolve(cfgDir, cfg.baseline)
              : undefined;

        const report = await audit(target, {
          offline,
          siteUrl,
          ignore,
          maxPages,
          concurrency: cfg?.concurrency,
          timeoutMs: cfg?.timeout,
          as: cfg?.as,
          discovery,
          validateImages: cfg?.images,
          includeRedirects: cfg?.includeRedirects,
          platforms: cfg?.platforms,
          overrides: cfg?.overrides,
        });
        const brief = toBriefReport(report, { failuresOnly, siteUrl });
        return ok(forAgent(await withBaseline(brief, report, baselinePath)));
      }

      case "audit_url": {
        const url = typeof args.url === "string" ? args.url.trim() : "";
        if (!url || !isHttpUrl(url)) return fail("url must be an http:// or https:// URL.");
        const configPath = typeof args.configPath === "string" && args.configPath.trim() ? args.configPath.trim() : undefined;
        const loaded = configPath
          ? await loadConfig({ configPath })
          : await loadConfig({ cwd: process.cwd() }).catch(() => null);
        const cfg = loaded?.config;
        const cfgDir = loaded?.dir ?? process.cwd();

        const siteUrl = typeof args.siteUrl === "string" ? args.siteUrl : cfg?.siteUrl;
        const sitemap = typeof args.sitemap === "boolean" ? args.sitemap : undefined;
        const maxPages = typeof args.maxPages === "number" && args.maxPages > 0 ? args.maxPages : cfg?.maxPages;
        const discovery = typeof args.discovery === "boolean" ? args.discovery : (cfg?.discovery ?? true);
        const timeoutMs = typeof args.timeoutMs === "number" && args.timeoutMs > 0 ? args.timeoutMs : cfg?.timeout;
        const as = typeof args.as === "string" && args.as.trim() ? args.as.trim() : cfg?.as;
        const baselinePath =
          typeof args.baselinePath === "string" && args.baselinePath.trim()
            ? args.baselinePath
            : cfg?.baseline
              ? path.resolve(cfgDir, cfg.baseline)
              : undefined;

        const report = await audit(url, {
          siteUrl,
          sitemap,
          maxPages,
          concurrency: cfg?.concurrency,
          discovery,
          validateImages: cfg?.images,
          ignore: cfg?.ignore,
          includeRedirects: cfg?.includeRedirects,
          platforms: cfg?.platforms,
          overrides: cfg?.overrides,
          timeoutMs,
          as,
        });
        const failuresOnly =
          typeof args.failuresOnly === "boolean"
            ? args.failuresOnly
            : report.target.type === "sitemap";
        const brief = toBriefReport(report, { failuresOnly, siteUrl });
        return ok(forAgent(await withBaseline(brief, report, baselinePath)));
      }

      case "check_image": {
        const source = typeof args.source === "string" ? args.source.trim() : "";
        if (!source) return fail("source is required (local file path or https:// URL).");
        const timeoutMs = typeof args.timeoutMs === "number" && args.timeoutMs > 0 ? args.timeoutMs : undefined;
        return ok(await assessImage(source, { timeoutMs }));
      }

      case "explain_code": {
        const query = typeof args.code === "string" ? args.code.trim() : "";
        if (query.toLowerCase() === "gold") {
          return ok({
            about: "Gold is the level above 100 points. summary.gold says whether it is earned, and lists the codes still to fix.",
            fix: "Score 100 on every page, then clear each of these codes.",
            codes: Object.keys(GOLD_CODES),
          });
        }
        const { exact, matches } = lookupCode(query);
        if (exact) return ok({ code: exact.code, ...exact.info });
        if (matches.length === 0) return fail(`Unknown warning code: "${query}".`);
        const entries = matches.map(({ code, info }) => ({ code, ...info }));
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
        return ok(truncateLists({ summary: renderDiffSummary(diff).trim(), diff }));
      }

      case "generate_og_image": {
        const target = typeof args.target === "string" && args.target.trim() ? args.target.trim() : ".";
        const rawTheme = typeof args.theme === "string" ? args.theme.trim().toLowerCase() : undefined;
        const theme =
          rawTheme && (OG_THEMES as readonly string[]).includes(rawTheme)
            ? (rawTheme as OgTheme)
            : undefined;
        if (rawTheme && !theme) {
          return fail(`theme must be one of ${OG_THEMES.join(", ")}.`);
        }
        const rawFormat = typeof args.format === "string" ? args.format.trim().toLowerCase() : undefined;
        const format = rawFormat === "png" || rawFormat === "svg" ? rawFormat : undefined;
        if (rawFormat && !format) {
          return fail('format must be "png" or "svg".');
        }
        const result = await generateOgImage(target, {
          title: typeof args.title === "string" ? args.title : undefined,
          subtitle: typeof args.subtitle === "string" ? args.subtitle : undefined,
          site: typeof args.site === "string" ? args.site : undefined,
          eyebrow: typeof args.eyebrow === "string" ? args.eyebrow : undefined,
          siteUrl: typeof args.siteUrl === "string" ? args.siteUrl : undefined,
          theme,
          accent: typeof args.accent === "string" ? args.accent : undefined,
          logo: typeof args.logo === "string" ? args.logo : undefined,
          format,
          output: typeof args.output === "string" ? args.output : undefined,
          force: typeof args.force === "boolean" ? args.force : undefined,
          dryRun: typeof args.dryRun === "boolean" ? args.dryRun : undefined,
        });
        return ok(result);
      }

      case "generate_llms_txt": {
        const target = typeof args.target === "string" && args.target.trim() ? args.target.trim() : ".";
        const result = await generateLlmsTxt(target, {
          siteUrl: typeof args.siteUrl === "string" ? args.siteUrl : undefined,
          title: typeof args.title === "string" ? args.title : undefined,
          summary: typeof args.summary === "string" ? args.summary : undefined,
          output: typeof args.output === "string" ? args.output : undefined,
          force: typeof args.force === "boolean" ? args.force : undefined,
          dryRun: typeof args.dryRun === "boolean" ? args.dryRun : undefined,
        });
        return ok(result);
      }

      default:
        return fail(`Unknown tool: ${name}`);
    }
  } catch (err) {
    return fail(describeFetchError(err));
  }
}

/** Worst pages first, with long lists cut, so the most useful part of a big report always fits. */
function forAgent(brief: BriefReport): BriefReport {
  return truncateLists({ ...brief, pages: [...brief.pages].sort((a, b) => a.score - b.score) });
}

async function withBaseline(
  brief: BriefReport,
  report: AuditReport,
  baselinePath: unknown,
): Promise<BriefReport | (BriefReport & { baseline: ReturnType<typeof evaluateBaseline> })> {
  if (typeof baselinePath !== "string" || !baselinePath.trim()) return brief;
  const prevRaw = await fsp.readFile(path.resolve(baselinePath), "utf8");
  const baseline = evaluateBaseline(JSON.parse(prevRaw), report);
  return { ...brief, baseline };
}

/** Look for shipcard.config.json or package.json#shipcard starting from the target folder up to its parent. */
async function loadProjectConfig(target: string, configPath?: string): Promise<LoadedConfig | null> {
  if (configPath) return loadConfig({ configPath });
  const abs = path.resolve(target);
  const st = await fsp.stat(abs).catch(() => null);
  const startDir = st?.isFile() ? path.dirname(abs) : abs;
  for (const dir of candidateRoots(startDir, 1)) {
    const found = await loadConfig({ cwd: dir });
    if (found) return found;
  }
  return null;
}

/** Run the MCP JSON-RPC 2.0 server over stdin/stdout until EOF. */
export async function runMcpServer(): Promise<number> {
  let stdoutClosed = false;
  const onStdoutError = (err: NodeJS.ErrnoException) => {
    if (err.code === "EPIPE") stdoutClosed = true;
  };
  process.stdout.on("error", onStdoutError);
  const safeWrite = (payload: JsonRpcResponse) => {
    if (stdoutClosed || process.stdout.destroyed) return;
    try {
      process.stdout.write(JSON.stringify(payload) + "\n");
    } catch {
      stdoutClosed = true;
    }
  };

  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  try {
    for await (const line of rl) {
      if (stdoutClosed) break;
      const trimmed = line.trim();
      if (!trimmed) continue;
      let raw: unknown;
      try {
        raw = JSON.parse(trimmed);
      } catch {
        safeWrite({
          jsonrpc: "2.0",
          id: null,
          error: { code: -32700, message: "Parse error" },
        });
        continue;
      }
      if (!raw || typeof raw !== "object" || Array.isArray(raw) || typeof (raw as Record<string, unknown>).method !== "string") {
        safeWrite({
          jsonrpc: "2.0",
          id: null,
          error: { code: -32600, message: "Invalid Request" },
        });
        continue;
      }
      const response = await handleMcpMessage(raw as JsonRpcRequest);
      if (response) {
        safeWrite(response);
      }
    }
  } finally {
    process.stdout.off("error", onStdoutError);
  }
  return 0;
}
