import fsp from "node:fs/promises";
import path from "node:path";
import { loadConfig } from "../config/load.js";
import { defaultBuildDirForFramework, detectFramework, inferSiteUrlFromProject } from "../frameworks/detect.js";
import { assessImage, type ImageAssessment } from "../image/validate.js";
import { RECOMMENDED_IMAGE_HEIGHT, RECOMMENDED_IMAGE_WIDTH } from "../limits.js";
import { extractMeta } from "../meta/extract.js";
import type { FrameworkInfo } from "../types.js";

export const OG_THEMES = ["dark", "light", "gradient"] as const;
export type OgTheme = (typeof OG_THEMES)[number];

export type OgImageSvgInput = {
  title: string;
  subtitle?: string;
  site?: string;
  eyebrow?: string;
  theme?: OgTheme;
  accent?: string;
  /** Optional base64 data URI for an embedded brand logo (PNG/JPEG/WebP/SVG). */
  logoDataUri?: string;
};

export type GenerateOgImageOptions = {
  title?: string;
  subtitle?: string;
  site?: string;
  eyebrow?: string;
  theme?: OgTheme;
  accent?: string;
  /** Path to a local logo file (PNG, JPEG, WebP, or SVG) to embed on the card. */
  logo?: string;
  /** Optional path to a local .ttf/.otf font file for custom typography. */
  font?: string;
  /** Output format: "png" (default, 1200x630 via @resvg/resvg-js) or "svg". */
  format?: "png" | "svg";
  /** Explicit output file path. Auto-selects public/og.png, static/og.png, or app/opengraph-image.png. */
  output?: string;
  /** Production site origin used to generate ready-to-paste og:image meta tags. */
  siteUrl?: string;
  /** Preview target path and tags without writing a file. */
  dryRun?: boolean;
  /** Overwrite an existing output file. Default false. */
  force?: boolean;
};

export type GenerateOgImageResult = {
  outputPath: string;
  status: "created" | "updated" | "skipped";
  format: "png" | "svg";
  dryRun: boolean;
  title: string;
  subtitle: string | null;
  site: string | null;
  theme: OgTheme;
  accent: string;
  width: number;
  height: number;
  sizeBytes: number | null;
  assessment: ImageAssessment | null;
  snippet: string;
  framework: string | null;
};

const DEFAULT_ACCENT = "#6366f1";
const HEX_COLOR_RE = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;

/** Render a crisp 1200x630 Open Graph card as standalone SVG. */
export function renderOgImageSvg(input: OgImageSvgInput): string {
  const width = RECOMMENDED_IMAGE_WIDTH;
  const height = RECOMMENDED_IMAGE_HEIGHT;
  const theme: OgTheme = input.theme ?? "dark";
  const accent = normalizeHexColor(input.accent) ?? DEFAULT_ACCENT;
  const title = (input.title || "Untitled Site").replace(/\s+/g, " ").trim();
  const subtitle = input.subtitle?.replace(/\s+/g, " ").trim() || "";
  const site = input.site?.replace(/\s+/g, " ").trim() || "";
  const eyebrow = input.eyebrow?.replace(/\s+/g, " ").trim() || "";

  const palette = themePalette(theme, accent);

  // Adaptive headline sizing & wrapping for safe 1032px content width
  const titleFontSize = title.length <= 28 ? 66 : title.length <= 58 ? 56 : 48;
  const titleLineHeight = Math.round(titleFontSize * 1.18);
  const titleCharsPerLine = titleFontSize >= 64 ? 25 : titleFontSize >= 54 ? 30 : 35;
  const titleLines = wrapText(title, titleCharsPerLine, 3);

  const subFontSize = 27;
  const subLineHeight = 40;
  const subLines = subtitle ? wrapText(subtitle, 60, 2) : [];

  // Vertically balance headline + subtitle block between header (y=130) and footer (y=515)
  const titleBlockH = titleLines.length * titleLineHeight;
  const gapH = subLines.length > 0 ? 26 : 0;
  const subBlockH = subLines.length * subLineHeight;
  const totalBlockH = titleBlockH + gapH + subBlockH;
  const contentTop = Math.round(145 + Math.max(0, (355 - totalBlockH) / 2));
  const titleFirstBaseline = contentTop + titleFontSize;
  const subFirstBaseline = titleFirstBaseline + (titleLines.length - 1) * titleLineHeight + gapH + subFontSize;

  const fontStack =
    "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, 'Liberation Sans', 'DejaVu Sans', sans-serif";

  const monogram = initialsFor(site || title);
  const brandLabel = site || (eyebrow ? "" : sliceChars(title, 28));

  const titleSvg = titleLines
    .map(
      (line, i) =>
        `<text x="84" y="${titleFirstBaseline + i * titleLineHeight}" fill="${palette.title}" font-family="${fontStack}" font-size="${titleFontSize}" font-weight="700" letter-spacing="-0.03em">${esc(line)}</text>`,
    )
    .join("\n  ");

  const subSvg = subLines
    .map(
      (line, i) =>
        `<text x="84" y="${subFirstBaseline + i * subLineHeight}" fill="${palette.subtitle}" font-family="${fontStack}" font-size="${subFontSize}" font-weight="400">${esc(line)}</text>`,
    )
    .join("\n  ");

  const logoBlock = input.logoDataUri
    ? `<clipPath id="logoClip"><rect x="84" y="68" width="46" height="46" rx="11" /></clipPath>
  <image href="${esc(input.logoDataUri)}" x="84" y="68" width="46" height="46" preserveAspectRatio="xMidYMid slice" clip-path="url(#logoClip)" />`
    : `<rect x="84" y="68" width="46" height="46" rx="11" fill="${palette.badgeBg}" />
  <text x="107" y="99" text-anchor="middle" fill="${palette.badgeFg}" font-family="${fontStack}" font-size="22" font-weight="700">${esc(monogram)}</text>`;

  const eyebrowLen = Array.from(eyebrow).length;
  const eyebrowPill = eyebrow
    ? `<rect x="${width - 84 - Math.min(340, eyebrowLen * 11 + 36)}" y="73" width="${Math.min(340, eyebrowLen * 11 + 36)}" height="36" rx="18" fill="${palette.pillBg}" stroke="${palette.pillBorder}" stroke-width="1" />
  <text x="${width - 84 - Math.min(340, eyebrowLen * 11 + 36) / 2}" y="96" text-anchor="middle" fill="${palette.pillText}" font-family="${fontStack}" font-size="16" font-weight="600">${esc(sliceChars(eyebrow, 28))}</text>`
    : "";

  const footerText = site || "1200x630 Open Graph Card";

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <defs>
    <linearGradient id="bgGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${palette.bgStart}" />
      <stop offset="100%" stop-color="${palette.bgEnd}" />
    </linearGradient>
    <radialGradient id="glowTopRight" cx="88%" cy="14%" r="62%">
      <stop offset="0%" stop-color="${accent}" stop-opacity="${palette.glowPrimaryOpacity}" />
      <stop offset="100%" stop-color="${accent}" stop-opacity="0" />
    </radialGradient>
    <radialGradient id="glowBottomLeft" cx="12%" cy="92%" r="54%">
      <stop offset="0%" stop-color="${accent}" stop-opacity="${palette.glowSecondaryOpacity}" />
      <stop offset="100%" stop-color="${accent}" stop-opacity="0" />
    </radialGradient>
    <pattern id="dotGrid" width="32" height="32" patternUnits="userSpaceOnUse">
      <circle cx="2" cy="2" r="1.25" fill="${palette.dotColor}" fill-opacity="${palette.dotOpacity}" />
    </pattern>
  </defs>

  <rect width="${width}" height="${height}" fill="url(#bgGrad)" />
  <rect width="${width}" height="${height}" fill="url(#dotGrid)" />
  <rect width="${width}" height="${height}" fill="url(#glowTopRight)" />
  <rect width="${width}" height="${height}" fill="url(#glowBottomLeft)" />

  <rect x="28" y="28" width="${width - 56}" height="${height - 56}" rx="24" fill="none" stroke="${palette.frame}" stroke-width="1.5" />

  ${logoBlock}
  ${brandLabel ? `<text x="146" y="99" fill="${palette.brand}" font-family="${fontStack}" font-size="24" font-weight="600">${esc(brandLabel)}</text>` : ""}
  ${eyebrowPill}

  ${titleSvg}
  ${subSvg}

  <line x1="84" y1="528" x2="${width - 84}" y2="528" stroke="${palette.divider}" stroke-width="1" />
  <circle cx="92" cy="562" r="5" fill="${accent}" />
  <text x="110" y="569" fill="${palette.footer}" font-family="${fontStack}" font-size="21" font-weight="500">${esc(footerText)}</text>
</svg>
`;
}

/** Rasterize an SVG string to a 1200x630 PNG Buffer via `@resvg/resvg-js`. */
export async function renderSvgToPng(svg: string, options: { fontPath?: string } = {}): Promise<Buffer> {
  let ResvgCtor: typeof import("@resvg/resvg-js").Resvg;
  try {
    const mod = await import("@resvg/resvg-js");
    ResvgCtor = mod.Resvg;
  } catch (err) {
    throw new Error(
      `PNG rendering requires optional dependency "@resvg/resvg-js". Install it with "npm i -D @resvg/resvg-js", or re-run with "--format svg".`,
      { cause: err },
    );
  }

  const fontFiles = options.fontPath ? [path.resolve(options.fontPath)] : undefined;
  const resvg = new ResvgCtor(svg, {
    fitTo: { mode: "width", value: RECOMMENDED_IMAGE_WIDTH },
    font: {
      loadSystemFonts: !fontFiles,
      ...(fontFiles ? { fontFiles } : {}),
      defaultFontFamily: "sans-serif",
    },
  });
  return resvg.render().asPng();
}

/**
 * Generate a 1200x630 Open Graph image (PNG or SVG) for a site or project,
 * inferring title, description, domain, and framework output directory automatically.
 */
export async function generateOgImage(
  target = ".",
  options: GenerateOgImageOptions = {},
): Promise<GenerateOgImageResult> {
  const absTarget = path.resolve(target);
  const format: "png" | "svg" = options.format ?? "png";
  const theme: OgTheme = options.theme ?? "dark";
  const accent = normalizeHexColor(options.accent) ?? DEFAULT_ACCENT;

  if (options.accent && !normalizeHexColor(options.accent)) {
    throw new Error(`Invalid --accent color "${options.accent}". Use a hex color like "#6366f1".`);
  }

  const [loadedConfig, framework, projectSiteUrl, pkgMeta] = await Promise.all([
    loadConfig({ cwd: absTarget }).catch(() => null),
    detectFramework(absTarget),
    inferSiteUrlFromProject(absTarget),
    readPackageMeta(absTarget),
  ]);

  const homeMeta = await readHomePageMeta(absTarget, framework, loadedConfig?.config.target);
  const siteUrl =
    normalizeSiteBaseUrl(options.siteUrl) ??
    normalizeSiteBaseUrl(loadedConfig?.config.siteUrl) ??
    normalizeSiteBaseUrl(projectSiteUrl ?? undefined);

  const site =
    options.site?.trim() ||
    (siteUrl ? hostnameOf(siteUrl) : null) ||
    homeMeta?.siteName?.trim() ||
    null;

  const title =
    options.title?.trim() ||
    homeMeta?.title?.trim() ||
    humanizeName(pkgMeta?.name) ||
    humanizeName(path.basename(absTarget)) ||
    "My Website";

  const subtitle =
    options.subtitle?.trim() ||
    homeMeta?.description?.trim() ||
    pkgMeta?.description?.trim() ||
    null;

  const logoDataUri = options.logo ? await readLogoDataUri(options.logo) : undefined;

  const svg = renderOgImageSvg({
    title,
    subtitle: subtitle ?? undefined,
    site: site ?? undefined,
    eyebrow: options.eyebrow,
    theme,
    accent,
    logoDataUri,
  });

  const outputPath = await resolveOgOutputPath(options.output, absTarget, framework, format);
  const exists = await fsp.stat(outputPath).then(() => true, () => false);

  let status: GenerateOgImageResult["status"];
  let sizeBytes: number | null = null;
  let assessment: ImageAssessment | null = null;

  if (exists && !options.force) {
    status = "skipped";
  } else {
    status = exists ? "updated" : "created";
    if (!options.dryRun) {
      const payload = format === "png" ? await renderSvgToPng(svg, { fontPath: options.font }) : Buffer.from(svg, "utf8");
      sizeBytes = payload.byteLength;
      await fsp.mkdir(path.dirname(outputPath), { recursive: true });
      await fsp.writeFile(outputPath, payload);
      if (format === "png") {
        assessment = await assessImage(outputPath);
      }
    }
  }

  const snippet = buildIntegrationSnippet({
    outputPath,
    framework,
    siteUrl: siteUrl ?? (site ? `https://${site}` : "https://your-domain.com"),
    title,
    format,
  });

  return {
    outputPath,
    status,
    format,
    dryRun: !!options.dryRun,
    title,
    subtitle,
    site,
    theme,
    accent,
    width: RECOMMENDED_IMAGE_WIDTH,
    height: RECOMMENDED_IMAGE_HEIGHT,
    sizeBytes,
    assessment,
    snippet,
    framework: framework?.name ?? null,
  };
}

async function resolveOgOutputPath(
  explicitOutput: string | undefined,
  absTarget: string,
  framework: FrameworkInfo | undefined,
  format: "png" | "svg",
): Promise<string> {
  if (explicitOutput) return path.resolve(explicitOutput);
  const ext = format === "png" ? "png" : "svg";

  if (framework?.id === "nextjs-app" && format === "png") {
    const srcApp = path.join(framework.rootDir, "src", "app");
    const appDir = (await isDir(srcApp)) ? srcApp : path.join(framework.rootDir, "app");
    if (await isDir(appDir)) {
      return path.join(appDir, "opengraph-image.png");
    }
  }

  if (framework?.publicDir) {
    return path.join(framework.rootDir, framework.publicDir, `og.${ext}`);
  }

  return path.join(absTarget, `og.${ext}`);
}

function buildIntegrationSnippet(input: {
  outputPath: string;
  framework: FrameworkInfo | undefined;
  siteUrl: string;
  title: string;
  format: "png" | "svg";
}): string {
  const filename = path.basename(input.outputPath);
  if (input.framework?.id === "nextjs-app" && filename === "opengraph-image.png") {
    return `Next.js App Router automatically wires ${path.relative(input.framework.rootDir, input.outputPath)} into og:image and twitter:image (set metadataBase: new URL("${input.siteUrl}") in layout.tsx).`;
  }
  let publicRel = filename;
  if (input.framework?.publicDir) {
    const publicRoot = path.resolve(input.framework.rootDir, input.framework.publicDir);
    const rel = path.relative(publicRoot, input.outputPath);
    if (rel && !rel.startsWith("..") && !path.isAbsolute(rel)) {
      publicRel = rel.split(path.sep).join("/");
    }
  }
  const publicUrl = `${input.siteUrl.replace(/\/+$/, "")}/${publicRel.replace(/^\/+/, "")}`;
  return [
    `<meta property="og:image" content="${escAttr(publicUrl)}" />`,
    `<meta property="og:image:width" content="${RECOMMENDED_IMAGE_WIDTH}" />`,
    `<meta property="og:image:height" content="${RECOMMENDED_IMAGE_HEIGHT}" />`,
    `<meta property="og:image:alt" content="${escAttr(input.title)}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
  ].join("\n");
}

async function readHomePageMeta(
  absTarget: string,
  framework: FrameworkInfo | undefined,
  configTarget?: string,
): Promise<{ title: string | null; description: string | null; siteName: string | null } | null> {
  const candidates: string[] = [];
  if (configTarget) candidates.push(path.resolve(absTarget, configTarget, "index.html"));
  if (framework) {
    const buildDir = defaultBuildDirForFramework(framework);
    candidates.push(path.resolve(framework.rootDir, buildDir, "index.html"));
    candidates.push(path.join(framework.rootDir, ".next", "server", "app", "index.html"));
  }
  candidates.push(
    path.join(absTarget, "index.html"),
    path.join(absTarget, "dist", "index.html"),
    path.join(absTarget, "out", "index.html"),
    path.join(absTarget, "build", "index.html"),
    path.join(absTarget, "public", "index.html"),
  );

  for (const file of candidates) {
    const html = await fsp.readFile(file, "utf8").catch(() => null);
    if (!html) continue;
    const meta = extractMeta(html);
    return { title: meta.title, description: meta.description, siteName: meta.siteName };
  }
  return null;
}

async function readLogoDataUri(logoPath: string): Promise<string> {
  const abs = path.resolve(logoPath);
  const buf = await fsp.readFile(abs);
  const ext = path.extname(abs).toLowerCase();
  const mime =
    ext === ".svg"
      ? "image/svg+xml"
      : ext === ".jpg" || ext === ".jpeg"
        ? "image/jpeg"
        : ext === ".webp"
          ? "image/webp"
          : "image/png";
  return `data:${mime};base64,${buf.toString("base64")}`;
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

async function isDir(p: string): Promise<boolean> {
  const st = await fsp.stat(p).catch(() => null);
  return !!st?.isDirectory();
}

function normalizeHexColor(value: string | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  const withHash = trimmed.startsWith("#") ? trimmed : `#${trimmed}`;
  if (!HEX_COLOR_RE.test(withHash)) return null;
  if (withHash.length === 4) {
    const [, r, g, b] = withHash;
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  return withHash.toLowerCase();
}

function themePalette(theme: OgTheme, accent: string) {
  if (theme === "light") {
    return {
      bgStart: "#fafaf9",
      bgEnd: "#f4f4f5",
      glowPrimaryOpacity: "0.14",
      glowSecondaryOpacity: "0.08",
      dotColor: "#0f172a",
      dotOpacity: "0.06",
      frame: "#e4e4e7",
      badgeBg: accent,
      badgeFg: "#ffffff",
      brand: "#18181b",
      pillBg: "#ffffff",
      pillBorder: "#e4e4e7",
      pillText: "#3f3f46",
      title: "#09090b",
      subtitle: "#52525b",
      divider: "#e4e4e7",
      footer: "#3f3f46",
    };
  }
  if (theme === "gradient") {
    return {
      bgStart: "#0f172a",
      bgEnd: mixHex(accent, "#0f172a", 0.45),
      glowPrimaryOpacity: "0.42",
      glowSecondaryOpacity: "0.24",
      dotColor: "#ffffff",
      dotOpacity: "0.06",
      frame: "rgba(255,255,255,0.18)",
      badgeBg: "rgba(255,255,255,0.16)",
      badgeFg: "#ffffff",
      brand: "#f8fafc",
      pillBg: "rgba(255,255,255,0.12)",
      pillBorder: "rgba(255,255,255,0.22)",
      pillText: "#f8fafc",
      title: "#ffffff",
      subtitle: "#e2e8f0",
      divider: "rgba(255,255,255,0.18)",
      footer: "#e2e8f0",
    };
  }
  return {
    bgStart: "#0b0d12",
    bgEnd: "#111622",
    glowPrimaryOpacity: "0.24",
    glowSecondaryOpacity: "0.12",
    dotColor: "#ffffff",
    dotOpacity: "0.045",
    frame: "#1e293b",
    badgeBg: accent,
    badgeFg: "#ffffff",
    brand: "#e2e8f0",
    pillBg: "#151b28",
    pillBorder: "#263147",
    pillText: "#cbd5e1",
    title: "#f8fafc",
    subtitle: "#94a3b8",
    divider: "#1e293b",
    footer: "#cbd5e1",
  };
}

function mixHex(hexA: string, hexB: string, weightA: number): string {
  const a = parseRgb(hexA);
  const b = parseRgb(hexB);
  const w = Math.max(0, Math.min(1, weightA));
  const r = Math.round(a[0] * w + b[0] * (1 - w));
  const g = Math.round(a[1] * w + b[1] * (1 - w));
  const bl = Math.round(a[2] * w + b[2] * (1 - w));
  return `#${r.toString(16).padStart(2, "0")}${g.toString(16).padStart(2, "0")}${bl.toString(16).padStart(2, "0")}`;
}

function parseRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "");
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function wrapText(text: string, maxChars: number, maxLines: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = "";

  for (let i = 0; i < words.length; i++) {
    const word = words[i]!;
    const next = current ? `${current} ${word}` : word;
    if (charLen(next) <= maxChars) {
      current = next;
    } else {
      if (lines.length === maxLines - 1) {
        const rest = [current, ...words.slice(i)].filter(Boolean).join(" ");
        lines.push(
          charLen(rest) > maxChars
            ? sliceChars(rest, Math.max(1, maxChars - 1)).trimEnd() + "…"
            : rest,
        );
        return lines;
      }
      if (current) {
        lines.push(current);
        current = charLen(word) > maxChars ? sliceChars(word, Math.max(1, maxChars - 1)) + "…" : word;
      } else {
        lines.push(sliceChars(word, Math.max(1, maxChars - 1)) + "…");
        current = "";
      }
    }
  }
  if (current) lines.push(current);
  return lines.slice(0, maxLines);
}

function initialsFor(label: string): string {
  const clean = label.replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\.[a-z]{2,}$/i, "");
  const parts = clean.split(/[\s._-]+/).filter(Boolean);
  if (parts.length >= 2) {
    const a = Array.from(parts[0]!)[0] ?? "";
    const b = Array.from(parts[1]!)[0] ?? "";
    return (a + b).toUpperCase() || "SC";
  }
  return sliceChars(clean, 2).toUpperCase() || "SC";
}

function charLen(value: string): number {
  return Array.from(value).length;
}

function sliceChars(value: string, max: number): string {
  return Array.from(value).slice(0, Math.max(0, max)).join("");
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

function hostnameOf(url: string): string | null {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

function humanizeName(raw: string | undefined): string | null {
  if (!raw?.trim()) return null;
  const clean = raw.replace(/^@[^/]+\//, "").trim();
  if (!clean) return null;
  return clean
    .split(/[-_]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function escAttr(s: string): string {
  return esc(s);
}
