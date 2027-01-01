import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type {
  AuditReport,
  ImageAudit,
  PageReport,
  PageStatus,
  PlatformField,
  PlatformPreview,
  SearchAccessStatus,
  Warning,
} from "../types.js";
import { goldGaps } from "../audit/gold.js";
import { SEARCH_ACCESS_LABELS } from "../audit/verdict.js";
import { fixBundle, fixesForPage } from "../fixes/suggest.js";
import type { Fix } from "../fixes/types.js";
import { publicPageUrl, refreshLinks } from "../platforms/refresh.js";
import { MAX_IMAGE_FETCH_BYTES } from "../limits.js";
import { statusFromScore } from "../scoring/score.js";
import { PREVIEW_MARKER } from "../util/preview-file.js";
import { escapeHtml, joinWords, SEVERITY_ORDER } from "../util/text.js";
import { hostnameOf } from "../util/url.js";
import { PREVIEW_STYLES } from "./preview-styles.js";

const TARGET_TYPE_LABELS: Record<AuditReport["target"]["type"], string> = {
  url: "URL",
  folder: "Folder",
  file: "File",
  stdin: "Stdin",
  urls: "URLs",
  sitemap: "Sitemap",
};

const STATUS_LABELS: Record<PageStatus, string> = {
  pass: "Pass",
  warn: "Warn",
  fail: "Fail",
};

/** Render a self-contained HTML preview report with platform mockups and fix snippets. */
export function renderPreviewHtml(
  report: AuditReport,
  opts: { embedLocalImages?: boolean; siteUrl?: string } = {},
): string {
  const target = escapeHtml(report.target.input);
  const generated = escapeHtml(formatDate(new Date(report.createdAt)));
  const targetType = TARGET_TYPE_LABELS[report.target.type];
  const overall = statusFromScore(report.summary.score);

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
${PREVIEW_MARKER}
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>shipcard: ${target}</title>
<style>${PREVIEW_STYLES}</style>
</head>
<body>
<header class="front">
  <div class="container">
    <div class="topbar">
      <span class="brand">shipcard</span>
      <p class="run"><span>${generated}</span><span>v${escapeHtml(report.version)}</span></p>
    </div>
    <div class="headline">
      <div>
        <h1>${headline(report)}</h1>
        <p class="target">${targetType} <code>${target}</code>: ${tally(report)}</p>
        ${renderAccess(report)}
        ${renderGold(report)}
      </div>
      <div class="result">
        <p class="score" role="img" aria-label="Link preview score ${report.summary.score} out of 100, ${STATUS_LABELS[overall].toLowerCase()}">${report.summary.score}</p>
        <p class="score-label" aria-hidden="true">Link preview</p>
      </div>
    </div>
  </div>
</header>

<main class="container">
  ${renderSiteWarnings(report)}
  ${renderDiscoverabilityHtml(report)}
${report.pages.map((p) => renderPage(p, report, !!opts.embedLocalImages, opts.siteUrl)).join("\n")}
</main>

<footer class="footer">
  <p class="container">Previews approximate each platform's documented link-card rules. Real cards vary by viewport, locale, and cache.</p>
</footer>
</body>
</html>`;
}

function headline(report: AuditReport): string {
  const { failed, warnings, passed } = report.summary;
  const pages = (n: number) => `${n} page${n === 1 ? "" : "s"}`;
  if (failed > 0) return `${pages(failed)} will not share well`;
  if (warnings > 0) return `${pages(warnings)} could share better`;
  return passed > 0 ? "Your links are ready to share" : "No pages were scored";
}

function renderAccess(report: AuditReport): string {
  const access = report.summary.searchAccess;
  if (!access) return "";
  return `<p class="access">${icon(ACCESS_TONES[access.status])}<span><strong>Search and AI: ${SEARCH_ACCESS_LABELS[access.status]}.</strong> ${escapeHtml(access.message)}</span></p>`;
}

function renderGold(report: AuditReport): string {
  const gold = report.summary.gold;
  if (!gold) return "";
  if (gold.earned) {
    return `<p class="gold-banner"><span class="gold-tag">${GOLD_STAR_ICON}<span>Gold</span></span><span>Everything around the link preview is in order too.</span></p>`;
  }
  return `<p class="access gold-next">${icon("info")}<span><strong>Not Gold yet.</strong> Still to fix: ${escapeHtml(joinWords(goldGaps(gold)))}.</span></p>`;
}

const GOLD_STAR_ICON = `<svg class="icon" width="12" height="12" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M8 1l1.8 5.2L15 8l-5.2 1.8L8 15l-1.8-5.2L1 8l5.2-1.8z"/></svg>`;

function tally(report: AuditReport): string {
  const { passed, warnings, failed, skipped, notScored } = report.summary;
  const parts = [`${passed} pass`, `${warnings} warn`, `${failed} fail`];
  if (skipped) parts.push(`${skipped} skipped`);
  if (notScored) parts.push(`${notScored} noindex, not scored`);
  return parts.join(", ");
}

type Tone = "pass" | "warn" | "fail" | "info";

const ACCESS_TONES: Record<SearchAccessStatus, Tone> = { open: "pass", partial: "warn", blocked: "fail", unknown: "info" };

const ICON_PATHS: Record<Tone, string> = {
  pass: "M3.5 8.5l3 3 6-7",
  warn: "M8 3v6M8 12.2v.3",
  fail: "M4 4l8 8M12 4l-8 8",
  info: "M8 7v6M8 3.7v.3",
};

function icon(tone: Tone): string {
  return `<svg class="icon" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${ICON_PATHS[tone]}"/></svg>`;
}

function state(tone: Tone, text: string): string {
  return `<span class="state tone-${tone}">${icon(tone)}<span>${escapeHtml(text)}</span></span>`;
}

function renderNotes(warnings: Warning[], text: (w: Warning) => string = (w) => w.message): string {
  if (warnings.length === 0) return "";
  const tones = { error: "fail", warning: "warn", info: "info" } as const;
  const items = [...warnings]
    .sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity])
    .map((w) => `<li class="note tone-${tones[w.severity]}">${icon(tones[w.severity])}<span>${escapeHtml(text(w))}</span></li>`);
  return `<ul class="notes">${items.join("")}</ul>`;
}

function renderSiteWarnings(report: AuditReport): string {
  const warnings = report.siteWarnings ?? [];
  if (warnings.length === 0) return "";
  const pagesOf = new Map<Warning, string[]>(warnings.map((w) => [w, w.pages]));
  const describe = (w: Warning) => {
    const pages = pagesOf.get(w) ?? [];
    const more = pages.length > 5 ? `, +${pages.length - 5} more` : "";
    return `${w.message} (${pages.slice(0, 5).join(", ")}${more})`;
  };
  return `<section class="panel">
    <h2>Site-wide issues</h2>
    ${renderNotes(warnings, describe)}
  </section>`;
}

function renderDiscoverabilityHtml(report: AuditReport): string {
  const d = report.discoverability;
  if (!d) return "";
  const blockedSearch = d.robotsTxt.blocked.filter((c) => c.purpose === "search").length;
  const found = (ok: boolean, name: string) => state(ok ? "pass" : "warn", ok ? name : `${name} missing`);
  return `<section class="panel">
    <h2>Search and AI crawlers</h2>
    <div class="states">
      ${d.robotsTxt.unreadable ? "" : blockedSearch === 0 ? state("pass", "All allowed") : state(report.summary.searchAccess?.status === "partial" ? "warn" : "fail", `${blockedSearch} blocked`)}
      ${d.robotsTxt.unreadable ? state("info", "robots.txt could not be read") : found(d.robotsTxt.found, "robots.txt")}
      ${found(d.sitemap.found, "Sitemap")}
      ${found(d.llmsTxt.found, "llms.txt")}
    </div>
    ${renderNotes(d.warnings, (w) => (w.hint ? `${w.message} ${w.hint}` : w.message))}
  </section>`;
}

const STATUS_TONES: Record<PageStatus, Tone> = { pass: "pass", warn: "warn", fail: "fail" };

function renderPage(page: PageReport, report: AuditReport, embed: boolean, siteUrl?: string): string {
  const hostname = hostnameFor(page);
  const score = page.notScored
    ? state("info", `Not scored (${page.notScored})`)
    : state(STATUS_TONES[page.status], `${page.score}/100 ${STATUS_LABELS[page.status]}`);
  return `  <section class="page">
    <div class="page-head">
      <h2>${escapeHtml(page.path)}</h2>
      ${score}
    </div>
    <div class="preview-grid">
${page.platforms.map((p) => renderPlatformCard(p, page, hostname, embed)).join("\n")}
    </div>
    ${renderFixesSection(page, report, siteUrl)}
    ${renderRefreshLinks(page)}
  </section>`;
}

function renderRefreshLinks(page: PageReport): string {
  const url = publicPageUrl(page);
  if (!url) return "";
  const links = refreshLinks(url)
    .map((l) => `<a href="${escapeHtml(l.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(l.label)}</a>`)
    .join(" · ");
  return `<p class="refresh-links">After deploying a fix, refresh the cached card: ${links}</p>`;
}

function renderPlatformCard(
  preview: PlatformPreview,
  page: PageReport,
  hostname: string,
  embed: boolean,
): string {
  const audit = auditForPlatform(preview, page);
  return `      <article class="platform">
        <div class="platform-head">
          <h3>${escapeHtml(preview.label)}</h3>
          ${cardState(preview)}
        </div>
        ${renderMockup(preview, audit, hostname, embed)}
        ${renderDetails(preview, audit)}
        ${renderNotes(preview.warnings)}
      </article>`;
}

function cardState(preview: PlatformPreview): string {
  if (preview.cardLayout === "none") return state("fail", "No preview");
  if (!preview.image.url) return state("warn", "Text only");
  if (preview.cardLayout === "summary") return state("pass", "Small image");
  return state("pass", preview.cardLayout === "large" ? "Large image" : "Image shows");
}

function auditForPlatform(preview: PlatformPreview, page: PageReport): ImageAudit | null {
  if (!preview.image.url) return null;
  if (page.images && page.images.length > 0) {
    const exact = page.images.find((i) => i.source === preview.image.url);
    if (exact) return exact;
  }
  return page.image;
}

function renderFixesSection(page: PageReport, report: AuditReport, siteUrl?: string): string {
  const fixes = fixesForPage(page, report, { siteUrl });
  if (fixes.length === 0) return "";

  const points = fixes.reduce((sum, f) => sum + f.weight, 0);
  const bundle = fixBundle(fixes);
  return `<div class="fixes">
      <div class="fixes-head">
        <h3>What to fix</h3>
        ${points > 0 ? `<p class="muted">${page.score} → ${Math.min(100, page.score + points)} points</p>` : ""}
      </div>
      <ol>
${fixes.map(renderFixItem).join("\n")}
      </ol>
      ${
        bundle
          ? `<details class="fix-bundle">
        <summary>All snippets together</summary>
        <pre class="code-block" tabindex="0"><code>${escapeHtml(bundle)}</code></pre>
      </details>`
          : ""
      }
    </div>`;
}

function renderFixItem(fix: Fix): string {
  return `        <li class="fix">
          <span class="fix-pts${fix.weight > 0 ? "" : " tip"}">${fix.weight > 0 ? `+${fix.weight}` : "Tip"}</span>
          <div>
            <h4>${escapeHtml(fix.label)}</h4>
            <p>${escapeHtml(fix.explain)}</p>
            ${fix.snippet ? `<pre class="code-block" tabindex="0"><code>${escapeHtml(fix.snippet)}</code></pre>` : ""}
          </div>
        </li>`;
}

function renderMockup(
  preview: PlatformPreview,
  audit: ImageAudit | null,
  hostname: string,
  embed: boolean,
): string {
  if (preview.cardLayout === "none") {
    return `<div class="mock mock-none">${escapeHtml(preview.label)} will not show a preview for ${escapeHtml(hostname)}.</div>`;
  }

  const imgSrc = imageSrcFor(preview, audit, embed);
  const classes = ["mock", `mock-${preview.platform}`, imgSrc ? "has-img" : "no-img", ...(preview.cardLayout === "summary" ? ["mock-side"] : [])];
  const desc = preview.description.value;
  return `<div class="${classes.join(" ")}">
          ${imgSrc ? `<div class="mock-media"><img src="${escapeHtml(imgSrc)}" alt="" loading="lazy"></div>` : ""}
          <div class="mock-body">
            <p class="mock-host">${escapeHtml(preview.siteName || hostname)}</p>
            <p class="mock-title">${escapeHtml(preview.title.value ?? "(No title)")}</p>
            ${desc ? `<p class="mock-desc">${escapeHtml(desc)}</p>` : ""}
          </div>
        </div>`;
}

function renderDetails(preview: PlatformPreview, audit: ImageAudit | null): string {
  const rows = [fieldRow("Title", preview.title)];
  if (preview.description.charLimit !== null) rows.push(fieldRow("Description", preview.description));
  rows.push(imageRow(preview, audit));
  return `<dl class="details">${rows.join("")}</dl>`;
}

function fieldRow(label: string, field: PlatformField): string {
  if (!field.value) return detailRow(label, flag("fail", "Missing"));
  const count = field.charLimit ? `${field.value.length}/${field.charLimit}` : `${field.value.length}`;
  return detailRow(
    label,
    `<code>${escapeHtml(field.source ?? "")}</code> <span class="muted">${count} chars</span>${field.truncated ? ` ${flag("warn", "Cut off")}` : ""}`,
  );
}

function imageRow(preview: PlatformPreview, audit: ImageAudit | null): string {
  if (!preview.image.url) return "";
  const dims = audit?.width && audit.height ? `${audit.width}x${audit.height}` : "unknown size";
  const status =
    audit === null
      ? flag("info", "Not checked")
      : preview.image.rendersAsLarge
        ? ""
        : preview.image.meetsMinimum
          ? flag("warn", "Shows small")
          : flag("fail", "Unavailable");
  return detailRow(
    "Image",
    `<code>${escapeHtml(preview.image.source ?? "")}</code> <span class="muted">${escapeHtml(dims)}</span> ${status}`,
  );
}

function detailRow(label: string, value: string): string {
  return `<div><dt>${label}</dt><dd>${value}</dd></div>`;
}

function flag(tone: Tone, text: string): string {
  return `<span class="flag tone-${tone}">${text}</span>`;
}

const SAFE_DATA_IMG_RE = /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i;

function imageSrcFor(
  preview: PlatformPreview,
  audit: ImageAudit | null,
  embed: boolean,
): string | null {
  if (!preview.image.url) return null;
  // Only allow embedding verified local image files that passed ImageAudit;
  // never read raw unvalidated HTML paths from disk (e.g. under --no-images or stdin).
  if (audit) {
    const canEmbed = embed && audit.found && !audit.external;
    return toImgSrc(audit.resolvedSource, canEmbed, audit.contentType);
  }
  return toImgSrc(preview.image.url, false, null);
}

function toImgSrc(value: string, embed: boolean, contentType: string | null): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^data:/i.test(trimmed)) {
    return SAFE_DATA_IMG_RE.test(trimmed) ? trimmed : null;
  }
  // Reject non-http schemes such as javascript:, file://, vbscript:, etc.
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) return null;

  if (embed) {
    try {
      const st = fs.statSync(trimmed);
      if (st.isFile() && st.size <= MAX_IMAGE_FETCH_BYTES) {
        const ct = (contentType || guessContentType(trimmed))?.toLowerCase() ?? null;
        if (ct && /^image\/(png|jpeg|webp|gif|svg\+xml)$/.test(ct)) {
          const buf = fs.readFileSync(trimmed);
          return `data:${ct};base64,${buf.toString("base64")}`;
        }
      }
    } catch {
      // fall through
    }
  }

  if (path.isAbsolute(trimmed)) return pathToFileURL(trimmed).href;
  return trimmed;
}

function guessContentType(filePath: string): string | null {
  const ext = filePath.split(".").pop()?.toLowerCase();
  if (ext === "jpg" || ext === "jpeg") return "image/jpeg";
  if (ext === "png") return "image/png";
  if (ext === "webp") return "image/webp";
  if (ext === "gif") return "image/gif";
  if (ext === "svg") return "image/svg+xml";
  return null;
}

function hostnameFor(page: PageReport): string {
  for (const candidate of [page.meta.canonical, page.meta.url, page.source]) {
    if (!candidate || !/^https?:\/\//i.test(candidate)) continue;
    const host = hostnameOf(candidate);
    if (host) return host;
  }
  return "your-site.com";
}

function formatDate(d: Date): string {
  return d.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}
