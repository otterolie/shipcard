import fsp from "node:fs/promises";
import path from "node:path";
import { audit } from "../audit/index.js";
import { loadConfig } from "../config/load.js";
import { llmsTxtProblems, pageUrlPath } from "../discovery/index.js";
import { detectFramework, inferSiteUrlFromProject } from "../frameworks/detect.js";
import type { PageReport } from "../types.js";
import { isHttpUrl, isLocalhostUrl, isPlaceholderUrl, normalizeSiteOrigin } from "../util/url.js";

export type GenerateLlmsOptions = {
  /** Production origin (e.g. https://acme.dev). Auto-inferred when omitted. */
  siteUrl?: string;
  /** Override the top-level `# Title` heading. */
  title?: string;
  /** Override the `> Summary` blockquote line. */
  summary?: string;
  /** Explicit output file path (defaults to `<publicDir>/llms.txt` or `<target>/llms.txt`). */
  output?: string;
  /** Preview generated content without writing to disk. */
  dryRun?: boolean;
  /** Overwrite an existing llms.txt file. Default false. */
  force?: boolean;
  /** Glob patterns of logical paths or basenames to skip. */
  ignore?: string[];
  /** Maximum pages to include. */
  maxPages?: number;
  /** Fetch live pages when target is a sitemap URL. Default true for folders. */
  offline?: boolean;
  /** Custom fetch implementation for URL/sitemap targets. */
  fetchImpl?: typeof fetch;
};

export type GenerateLlmsResult = {
  outputPath: string;
  status: "created" | "updated" | "unchanged" | "skipped";
  dryRun: boolean;
  siteUrl: string;
  siteUrlInferred: boolean;
  pagesIncluded: number;
  sections: number;
  content: string;
  problems: string[];
};

const SECTION_LABELS: Record<string, string> = {
  docs: "Documentation",
  doc: "Documentation",
  guide: "Guides",
  guides: "Guides",
  blog: "Blog",
  posts: "Blog",
  articles: "Articles",
  news: "News",
  api: "API",
  reference: "Reference",
  changelog: "Changelog",
  examples: "Examples",
  tutorials: "Tutorials",
  learn: "Learn",
  products: "Products",
  features: "Features",
  solutions: "Solutions",
  compare: "Comparisons",
  codes: "Reference",
};

/**
 * Generate a valid `/llms.txt` (per llmstxt.org) from a built site folder or sitemap URL.
 * Writes to the framework's public/static directory when detected, or `<target>/llms.txt`.
 */
export async function generateLlmsTxt(
  target = ".",
  options: GenerateLlmsOptions = {},
): Promise<GenerateLlmsResult> {
  const isRemote = isHttpUrl(target);
  const absTarget = isRemote ? process.cwd() : path.resolve(target);

  const [loadedConfig, framework, projectSiteUrl, pkgMeta] = isRemote
    ? [null, undefined, null, null]
    : await Promise.all([
        loadConfig({ cwd: absTarget }).catch(() => null),
        detectFramework(absTarget),
        inferSiteUrlFromProject(absTarget),
        readPackageMeta(absTarget),
      ]);

  const cfg = loadedConfig?.config;
  const auditTarget = isRemote
    ? target
    : target === "." && cfg?.target
      ? path.resolve(loadedConfig?.dir ?? absTarget, cfg.target)
      : target;

  const report = await audit(auditTarget, {
    offline: isRemote ? false : (options.offline ?? true),
    validateImages: false,
    discovery: false,
    siteUrl: options.siteUrl ?? cfg?.siteUrl ?? projectSiteUrl ?? undefined,
    ignore: options.ignore ?? cfg?.ignore,
    maxPages: options.maxPages ?? cfg?.maxPages,
    fetchImpl: options.fetchImpl,
  });

  const eligible = report.pages.filter(
    (p) =>
      p.notScored !== "noindex" &&
      !p.warnings.some((w) => w.code === "page-audit-failed"),
  );

  const inferredOrigin =
    normalizeSiteBaseUrl(options.siteUrl) ??
    normalizeSiteBaseUrl(cfg?.siteUrl) ??
    normalizeSiteBaseUrl(projectSiteUrl ?? undefined) ??
    inferOriginFromPages(eligible, isRemote ? target : undefined);

  const siteUrl = inferredOrigin ?? "https://example.com";
  const siteUrlInferred = inferredOrigin !== null;

  const home = findHomePage(eligible);
  const siteTitle = resolveSiteTitle(options.title, home, pkgMeta, siteUrl);
  const siteSummary = resolveSiteSummary(options.summary, home, pkgMeta, siteTitle);

  const { content, sections, pagesIncluded } = buildLlmsMarkdown({
    title: siteTitle,
    summary: siteSummary,
    siteUrl,
    pages: eligible,
  });

  const outputPath = resolveLlmsOutputPath(options.output, absTarget, framework, isRemote);
  const problems = llmsTxtProblems(content);

  const existing = await fsp.readFile(outputPath, "utf8").catch(() => null);
  let status: GenerateLlmsResult["status"];
  if (existing === content) {
    status = "unchanged";
  } else if (existing !== null && !options.force) {
    status = "skipped";
  } else {
    status = existing === null ? "created" : "updated";
    if (!options.dryRun) {
      await fsp.mkdir(path.dirname(outputPath), { recursive: true });
      await fsp.writeFile(outputPath, content, "utf8");
    }
  }

  return {
    outputPath,
    status,
    dryRun: !!options.dryRun,
    siteUrl,
    siteUrlInferred,
    pagesIncluded,
    sections,
    content,
    problems,
  };
}

function resolveLlmsOutputPath(
  explicitOutput: string | undefined,
  absTarget: string,
  framework: Awaited<ReturnType<typeof detectFramework>>,
  isRemote: boolean,
): string {
  if (explicitOutput) return path.resolve(explicitOutput);
  if (isRemote) return path.resolve("llms.txt");
  if (framework?.publicDir) {
    return path.join(framework.rootDir, framework.publicDir, "llms.txt");
  }
  return path.join(absTarget, "llms.txt");
}

function inferOriginFromPages(pages: PageReport[], remoteTarget?: string): string | null {
  if (remoteTarget) {
    const o = normalizeSiteOrigin(remoteTarget);
    if (o) return o;
  }
  for (const p of pages) {
    for (const candidate of [p.meta.canonical, p.meta.url, isHttpUrl(p.path) ? p.path : null]) {
      if (!candidate || !isHttpUrl(candidate)) continue;
      if (isLocalhostUrl(candidate) || isPlaceholderUrl(candidate)) continue;
      const origin = normalizeSiteOrigin(candidate);
      if (origin) return origin;
    }
  }
  return null;
}

function findHomePage(pages: PageReport[]): PageReport | undefined {
  return pages.find((p) => {
    const pathname = pageUrlPath(p.path);
    return pathname === "/" || pathname === "";
  }) ?? pages[0];
}

function resolveSiteTitle(
  explicit: string | undefined,
  home: PageReport | undefined,
  pkg: { name?: string; description?: string } | null,
  siteUrl: string,
): string {
  if (explicit?.trim()) return explicit.trim();
  if (home?.meta.siteName?.trim()) return home.meta.siteName.trim();
  if (home?.meta.title?.trim()) {
    const raw = home.meta.title.trim();
    const parts = raw.split(/\s+[|—–-]\s+/);
    if (parts.length >= 2 && parts[0]!.length >= 2 && parts[0]!.length <= 40) {
      return parts[0]!.trim();
    }
    return raw;
  }
  if (pkg?.name?.trim()) {
    return pkg.name.replace(/^@[^/]+\//, "").trim();
  }
  try {
    return new URL(siteUrl).hostname.replace(/^www\./, "");
  } catch {
    return "Website";
  }
}

function resolveSiteSummary(
  explicit: string | undefined,
  home: PageReport | undefined,
  pkg: { name?: string; description?: string } | null,
  siteTitle: string,
): string {
  if (explicit?.trim()) return cleanOneLine(explicit.trim(), 200);
  if (home?.meta.description?.trim()) return cleanOneLine(home.meta.description.trim(), 200);
  if (pkg?.description?.trim()) return cleanOneLine(pkg.description.trim(), 200);
  return `Key pages, guides, and documentation for ${siteTitle}.`;
}

function buildLlmsMarkdown(input: {
  title: string;
  summary: string;
  siteUrl: string;
  pages: PageReport[];
}): { content: string; sections: number; pagesIncluded: number } {
  const origin = input.siteUrl.replace(/\/+$/, "");
  const groups = new Map<string, Array<{ title: string; url: string; description: string | null }>>();

  const addTo = (section: string, item: { title: string; url: string; description: string | null }) => {
    const list = groups.get(section) ?? [];
    list.push(item);
    groups.set(section, list);
  };

  const seenUrls = new Set<string>();
  for (const page of input.pages) {
    const url = canonicalUrlForPage(page, origin);
    if (seenUrls.has(url)) continue;
    seenUrls.add(url);

    const pathname = pageUrlPath(page.path);
    const section = sectionForPath(pathname);
    const title = cleanPageTitle(page.meta.title, pathname, input.title);
    const desc = page.meta.description ? cleanOneLine(page.meta.description, 150) : null;
    addTo(section, { title, url, description: desc });
  }

  // Fallback entry if target had no scorable pages so llms.txt stays valid per llmstxt.org
  if (seenUrls.size === 0) {
    addTo("Pages", { title: "Home", url: `${origin}/`, description: input.summary });
  }

  const orderedSections = [...groups.keys()].sort((a, b) => {
    if (a === "Pages") return -1;
    if (b === "Pages") return 1;
    if (a === "Documentation") return -1;
    if (b === "Documentation") return 1;
    return a.localeCompare(b);
  });

  const lines: string[] = [`# ${cleanOneLine(input.title, 120)}`, "", `> ${input.summary}`];
  let pagesIncluded = 0;

  for (const section of orderedSections) {
    const items = groups.get(section)!;
    items.sort((a, b) => a.url.localeCompare(b.url));
    lines.push("", `## ${section}`, "");
    for (const item of items) {
      const label = escapeLinkText(item.title);
      const safeUrl = escapeLinkUrl(item.url);
      const suffix = item.description && item.description.toLowerCase() !== item.title.toLowerCase()
        ? `: ${item.description}`
        : "";
      lines.push(`- [${label}](${safeUrl})${suffix}`);
      pagesIncluded++;
    }
  }

  return {
    content: lines.join("\n") + "\n",
    sections: orderedSections.length,
    pagesIncluded,
  };
}

function canonicalUrlForPage(page: PageReport, origin: string): string {
  if (isHttpUrl(page.path)) return page.path;
  if (
    page.meta.canonical &&
    isHttpUrl(page.meta.canonical) &&
    !isLocalhostUrl(page.meta.canonical) &&
    !isPlaceholderUrl(page.meta.canonical)
  ) {
    return page.meta.canonical;
  }
  const pathname = pageUrlPath(page.path);
  return `${origin}${pathname.startsWith("/") ? pathname : `/${pathname}`}`;
}

function sectionForPath(pathname: string): string {
  const trimmed = pathname.replace(/^\/+|\/+$/g, "");
  if (!trimmed) return "Pages";
  const parts = trimmed.split("/");
  if (parts.length === 1) return "Pages";
  const seg = parts[0]!.toLowerCase();
  if (SECTION_LABELS[seg]) return SECTION_LABELS[seg];
  return seg
    .split(/[-_]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

function cleanPageTitle(rawTitle: string | null, pathname: string, siteTitle: string): string {
  if (rawTitle?.trim()) {
    let t = cleanOneLine(rawTitle.trim(), 90);
    const suffixPattern = new RegExp(`\\s+[|—–-]\\s+${escapeRegExp(siteTitle)}$`, "i");
    const stripped = t.replace(suffixPattern, "").trim();
    if (stripped.length >= 3) t = stripped;
    return t;
  }
  if (pathname === "/" || pathname === "") return "Home";
  const slug = pathname
    .replace(/\/$/, "")
    .split("/")
    .pop()!
    .replace(/\.html?$/i, "");
  return slug
    .split(/[-_]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

function cleanOneLine(text: string, maxLen: number): string {
  const single = text.replace(/\s+/g, " ").trim();
  if (single.length <= maxLen) return single;
  return single.slice(0, maxLen - 1).trimEnd() + "…";
}

function escapeLinkText(text: string): string {
  return text.replace(/[\[\]]/g, "");
}

function escapeLinkUrl(url: string): string {
  return url
    .replace(/\s+/g, "%20")
    .replace(/\(/g, "%28")
    .replace(/\)/g, "%29");
}

function normalizeSiteBaseUrl(raw: string | undefined): string | null {
  if (!raw?.trim()) return null;
  const trimmed = raw.trim();
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const u = new URL(candidate);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    const pathname = u.pathname.replace(/\/+$/, "");
    return pathname && pathname !== "/" ? `${u.origin}${pathname}` : u.origin;
  } catch {
    return null;
  }
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

async function readPackageMeta(dir: string): Promise<{ name?: string; description?: string } | null> {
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
