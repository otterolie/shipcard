// Generates the static documentation site into ./site-dist from src/codes.ts,
// schema/*.json, package.json, and docs/*.png. Zero extra dependencies.
// Run with `npm run build:site` (or `SITE_BASE_URL=... node scripts/build-site.mjs`).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CODES } from "../dist/codes.js";
import { PLATFORMS } from "../dist/types.js";
import { VERSION } from "../dist/version.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "site-dist");
const SITE_URL = (process.env.SITE_BASE_URL ?? "https://otterolie.github.io/shipcard").replace(/\/+$/, "");
const BASE_PATH = new URL(SITE_URL + "/").pathname.replace(/\/+$/, ""); // "" or "/shipcard"
const OG_IMAGE_URL = `${SITE_URL}/og.png`;

const configSchema = JSON.parse(fs.readFileSync(path.join(ROOT, "schema/config.schema.json"), "utf8"));

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

// Copy static assets and published JSON schemas
for (const asset of ["og.png", "shipcard-preview.png"]) {
  fs.copyFileSync(path.join(ROOT, "docs", asset), path.join(OUT, asset));
}
fs.mkdirSync(path.join(OUT, "schema"), { recursive: true });
for (const name of ["config.schema.json", "brief.schema.json", "report.schema.json"]) {
  fs.copyFileSync(path.join(ROOT, "schema", name), path.join(OUT, "schema", name));
}

const href = (relPath) => {
  const clean = relPath.startsWith("/") ? relPath : `/${relPath}`;
  return `${BASE_PATH}${clean}`;
};

const absUrl = (relPath) => {
  const clean = relPath.startsWith("/") ? relPath : `/${relPath}`;
  return `${SITE_URL}${clean}`;
};

const esc = (s) =>
  String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

function clampTitle(raw) {
  if (raw.length <= 68) return raw;
  return raw.slice(0, 67).trimEnd() + "…";
}

function clampDesc(raw, fallbackExtra) {
  let text = raw.replace(/\s+/g, " ").trim();
  if (text.length < 55 && fallbackExtra) {
    text = `${text} ${fallbackExtra}`.replace(/\s+/g, " ").trim();
  }
  if (text.length > 195) {
    text = text.slice(0, 194).trimEnd() + "…";
  }
  return text;
}

const GROUPS = [
  { id: "tags", title: "Missing & core tags", match: (c) => c.startsWith("missing-") || c === "invalid-twitter-card" || c === "duplicate-core-tags" || c === "meta-too-late" || c === "spa-client-only-shell" },
  { id: "content", title: "Title & description quality", match: (c) => c.startsWith("title-") || c.startsWith("description-") },
  { id: "urls", title: "URLs & domains", match: (c) => c.startsWith("og-url-") || c.startsWith("canonical-") || c === "placeholder-url" },
  { id: "images", title: "Social images (og:image)", match: (c) => c.startsWith("og-image-") },
  { id: "discovery", title: "Search & AI discoverability", match: (c) => /^(meta-robots-|x-robots-tag-|jsonld-|html-lang-|robots-|sitemap-|llms-txt-)/.test(c) },
  { id: "platforms", title: "Platform-specific rules", match: (c) => /^(platform-|meta-image|linkedin-|x-|pinterest-|discord-|whatsapp-|mastodon-|imessage-)/.test(c) },
  { id: "site", title: "Site-wide & audit errors", match: () => true },
];

const codeEntries = Object.entries(CODES).map(([code, info]) => {
  const group = GROUPS.find((g) => g.match(code)) ?? GROUPS[GROUPS.length - 1];
  return { code, ...info, group };
});

function layout({ title, description, canonicalPath, jsonLd, activeNav, body }) {
  const safeTitle = clampTitle(title);
  const safeDesc = clampDesc(
    description,
    "Checked automatically by shipcard CLI and MCP server before you deploy.",
  );
  const url = absUrl(canonicalPath);
  const nav = [
    { id: "home", label: "Overview", to: "/" },
    { id: "codes", label: `Warning codes (${codeEntries.length})`, to: "/codes/" },
    { id: "config", label: "Config", to: "/config/" },
    { id: "json", label: "JSON & MCP", to: "/json/" },
  ];

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(safeTitle)}</title>
  <meta name="description" content="${esc(safeDesc)}">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="shipcard">
  <meta property="og:title" content="${esc(safeTitle)}">
  <meta property="og:description" content="${esc(safeDesc)}">
  <meta property="og:url" content="${esc(url)}">
  <meta property="og:image" content="${esc(OG_IMAGE_URL)}">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="shipcard CLI auditing Open Graph cards, X cards, robots.txt, and llms.txt">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${esc(safeTitle)}">
  <meta name="twitter:description" content="${esc(safeDesc)}">
  <meta name="twitter:image" content="${esc(OG_IMAGE_URL)}">
  <link rel="canonical" href="${esc(url)}">
  <script type="application/ld+json">${JSON.stringify(jsonLd)}</script>
  <style>${styles()}</style>
</head>
<body>
  <header class="topbar">
    <div class="wrap topbar-inner">
      <a class="brand" href="${esc(href("/"))}"><span class="mark">sc</span>shipcard <span class="ver">v${esc(VERSION)}</span></a>
      <nav class="nav" aria-label="Primary">
        ${nav.map((n) => `<a href="${esc(href(n.to))}"${activeNav === n.id ? ' aria-current="page"' : ""}>${esc(n.label)}</a>`).join("\n        ")}
        <a href="https://shipcard.blendlines.com/">Live Checker</a>
        <a href="https://github.com/otterolie/shipcard">GitHub</a>
        <a href="https://www.npmjs.com/package/@otterolie/shipcard">npm</a>
      </nav>
    </div>
  </header>
  <main class="wrap main">
${body}
  </main>
  <footer class="footer">
    <div class="wrap footer-inner">
      <span>@otterolie/shipcard · MIT license · Node 22+ · 2 runtime dependencies</span>
      <span>
        <a href="${esc(href("/llms.txt"))}">llms.txt</a> ·
        <a href="${esc(href("/schema/config.schema.json"))}">config schema</a> ·
        <a href="${esc(href("/sitemap.xml"))}">sitemap</a>
      </span>
    </div>
  </footer>
</body>
</html>
`;
}

const sitemapPaths = [];

function writePage(relDir, html) {
  const outDir = relDir === "/" ? OUT : path.join(OUT, relDir.replace(/^\/+/, ""));
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, "index.html"), html, "utf8");
  sitemapPaths.push(relDir === "/" ? "/" : `/${relDir.replace(/^\/+|\/+$/g, "")}/`);
}

// 1. Homepage
writePage(
  "/",
  layout({
    title: "shipcard: audit social link cards & AI discoverability",
    description:
      "Check Open Graph and X/Twitter cards, robots.txt, sitemaps, llms.txt, and JSON-LD straight from your built HTML. CLI, Node library, and MCP server.",
    canonicalPath: "/",
    activeNav: "home",
    jsonLd: {
      "@context": "https://schema.org",
      "@type": "SoftwareApplication",
      name: "shipcard",
      applicationCategory: "DeveloperApplication",
      operatingSystem: "Cross-platform",
      softwareVersion: VERSION,
      url: absUrl("/"),
      codeRepository: "https://github.com/otterolie/shipcard",
      license: "https://opensource.org/licenses/MIT",
      description:
        "Audit Open Graph and X/Twitter social preview cards and search/AI discoverability from built HTML before deploying.",
    },
    body: `
    <section class="hero">
      <h1>Catch broken link cards before you deploy.</h1>
      <p class="lead"><code>shipcard</code> reads your built HTML, checks real <code>og:image</code> files, simulates link previews on ${PLATFORMS.length} platforms, and checks <code>robots.txt</code>, sitemaps, <code>llms.txt</code>, and JSON-LD. No browser, no uploads, two runtime dependencies.</p>
      <div class="cmd-row">
        <pre class="code"><code>npx @otterolie/shipcard ./dist --offline</code></pre>
      </div>
      <div class="hero-links">
        <a class="btn btn-primary" href="https://shipcard.blendlines.com/">Try live web checker</a>
        <a class="btn" href="${esc(href("/codes/"))}">Browse all ${codeEntries.length} warning codes</a>
        <a class="btn" href="${esc(href("/json/"))}">AI agent &amp; MCP setup</a>
        <a class="btn" href="${esc(href("/config/"))}">Config reference</a>
      </div>
    </section>

    <figure class="preview-frame">
      <img src="${esc(href("/shipcard-preview.png"))}" width="1260" height="1180" alt="shipcard --preview HTML report showing social link card mockups across Meta, LinkedIn, X, Pinterest, Slack, and Discord" loading="eager">
      <figcaption>Generated locally with <code>npx @otterolie/shipcard ./dist --offline --preview</code>.</figcaption>
    </figure>

    <section class="grid-3">
      <article class="box">
        <h2>Built output first</h2>
        <p>Audits <code>./dist</code>, <code>./out</code>, a single <code>.html</code> file, stdin, a live URL, or a sitemap. 1,000 offline pages finish in ~130 ms.</p>
      </article>
      <article class="box">
        <h2>Made for coding agents</h2>
        <p>Ships a zero-dependency stdio MCP server (<code>shipcard mcp</code>), compact <code>--brief</code> JSON, framework source-file mapping, and an Agent Skill.</p>
      </article>
      <article class="box">
        <h2>CI &amp; baselines</h2>
        <p>Output SARIF 2.1.0, GitHub Actions annotations, or an updating PR comment. Use <code>--baseline</code> so legacy warnings stay quiet while regressions fail CI.</p>
      </article>
    </section>

    <section class="section">
      <h2>Quick start</h2>
      <pre class="code"><code># Check a build folder using local images (no remote fetches)
npx @otterolie/shipcard ./dist --offline

# Wire MCP + Agent Skill + AGENTS.md + CI workflow
npx @otterolie/shipcard init --all
npx @otterolie/shipcard init --config --ci

# Preview safe tag patches for static HTML without modifying files
npx @otterolie/shipcard fix ./dist --dry-run

# Check a live site from its sitemap after deploying
npx @otterolie/shipcard https://example.com/sitemap.xml</code></pre>
    </section>

    <section class="section">
      <h2>Common issues shipcard catches</h2>
      <div class="code-grid">
        ${[
          "og-image-not-found",
          "whatsapp-image-too-large",
          "og-image-relative",
          "og-image-too-small",
          "robots-blocks-ai-search",
          "spa-client-only-shell",
          "missing-twitter-card",
          "llms-txt-missing",
        ]
          .map((c) => {
            const info = CODES[c];
            return `<a class="code-card" href="${esc(href(`/codes/${c}/`))}">
          <div class="code-card-head"><code>${esc(c)}</code><span class="sev sev-${info.severity}">${info.severity}</span></div>
          <p>${esc(info.about)}</p>
        </a>`;
          })
          .join("\n        ")}
      </div>
      <p style="margin-top:14px"><a href="${esc(href("/codes/"))}">View all ${codeEntries.length} warning codes →</a></p>
    </section>`,
  }),
);

// 2. Warning codes index
writePage(
  "/codes/",
  layout({
    title: "Warning codes | shipcard documentation",
    description: `All ${codeEntries.length} shipcard warning codes with severity, cause, and exact fix for Open Graph, X cards, images, robots.txt, sitemaps, llms.txt, and JSON-LD.`,
    canonicalPath: "/codes/",
    activeNav: "codes",
    jsonLd: {
      "@context": "https://schema.org",
      "@type": "CollectionPage",
      name: "shipcard warning codes",
      url: absUrl("/codes/"),
      description: `Catalogue of all ${codeEntries.length} warning codes emitted by shipcard.`,
    },
    body: `
    <h1>Warning codes</h1>
    <p class="lead">Every issue in a <code>shipcard</code> report has a stable <code>code</code>, a <code>severity</code> (<code>error</code>, <code>warning</code>, or <code>info</code>), a specific message, and a concrete fix. Look up any code from the terminal with <code>npx @otterolie/shipcard explain &lt;code&gt;</code>.</p>
    <div class="filter-bar">
      <input id="code-filter" type="search" placeholder="Filter ${codeEntries.length} codes (e.g. whatsapp, robots, linkedin, avif)..." aria-label="Filter warning codes">
    </div>
    ${GROUPS.map((group) => {
      const items = codeEntries.filter((e) => e.group.id === group.id);
      if (items.length === 0) return "";
      return `<section class="section code-group">
      <h2>${esc(group.title)}</h2>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Code</th><th>Severity</th><th>Meaning</th></tr></thead>
          <tbody>
            ${items
              .map(
                (item) => `<tr data-search="${esc(`${item.code} ${item.severity} ${item.about} ${item.fix}`.toLowerCase())}">
              <td><a href="${esc(href(`/codes/${item.code}/`))}"><code>${esc(item.code)}</code></a></td>
              <td><span class="sev sev-${item.severity}">${item.severity}</span></td>
              <td>${esc(item.about)}</td>
            </tr>`,
              )
              .join("\n            ")}
          </tbody>
        </table>
      </div>
    </section>`;
    }).join("\n    ")}
    <script>
      const input = document.getElementById("code-filter");
      if (input) {
        input.addEventListener("input", () => {
          const q = input.value.trim().toLowerCase();
          document.querySelectorAll("tbody tr").forEach((tr) => {
            tr.style.display = !q || tr.dataset.search.includes(q) ? "" : "none";
          });
        });
      }
    </script>`,
  }),
);

// 3. Individual page for every warning code
for (const entry of codeEntries) {
  const related = codeEntries.filter((e) => e.group.id === entry.group.id && e.code !== entry.code).slice(0, 6);
  const suppressSnippet = JSON.stringify(
    {
      $schema: absUrl("/schema/config.schema.json"),
      overrides: [{ files: ["/path/to/page/**"], suppress: [entry.code] }],
    },
    null,
    2,
  );

  writePage(
    `/codes/${entry.code}/`,
    layout({
      title: `${entry.code} | shipcard warning code`,
      description: `${entry.about} Fix: ${entry.fix}`,
      canonicalPath: `/codes/${entry.code}/`,
      activeNav: "codes",
      jsonLd: [
        {
          "@context": "https://schema.org",
          "@type": "TechArticle",
          headline: `${entry.code} (shipcard warning code)`,
          description: `${entry.about} ${entry.fix}`,
          url: absUrl(`/codes/${entry.code}/`),
          author: { "@type": "Person", name: "Otter Olie" },
        },
        {
          "@context": "https://schema.org",
          "@type": "BreadcrumbList",
          itemListElement: [
            { "@type": "ListItem", position: 1, name: "shipcard", item: absUrl("/") },
            { "@type": "ListItem", position: 2, name: "Warning codes", item: absUrl("/codes/") },
            { "@type": "ListItem", position: 3, name: entry.code, item: absUrl(`/codes/${entry.code}/`) },
          ],
        },
      ],
      body: `
    <p class="crumb"><a href="${esc(href("/"))}">shipcard</a> / <a href="${esc(href("/codes/"))}">Warning codes</a> / <span>${esc(entry.group.title)}</span></p>
    <div class="code-title">
      <h1><code>${esc(entry.code)}</code></h1>
      <span class="sev sev-${entry.severity}">${entry.severity}</span>
    </div>

    <section class="callout">
      <h2>What went wrong</h2>
      <p>${esc(entry.about)}</p>
      <h2>How to fix it</h2>
      <p>${esc(entry.fix)}</p>
    </section>

    <section class="section">
      <h2>Check your site locally</h2>
      <pre class="code"><code># Audit a build folder before deploying
npx @otterolie/shipcard ./dist --offline

# Or look up this warning code from the CLI
npx @otterolie/shipcard explain ${esc(entry.code)}</code></pre>
    </section>

    <section class="section">
      <h2>Suppress on specific routes</h2>
      <p>If this rule does not apply to certain pages, suppress it in <code>shipcard.config.json</code>:</p>
      <pre class="code"><code>${esc(suppressSnippet)}</code></pre>
    </section>

    ${
      related.length > 0
        ? `<section class="section">
      <h2>Related ${esc(entry.group.title.toLowerCase())} codes</h2>
      <ul class="rel-list">
        ${related.map((r) => `<li><a href="${esc(href(`/codes/${r.code}/`))}"><code>${esc(r.code)}</code></a> — ${esc(r.about)}</li>`).join("\n        ")}
      </ul>
    </section>`
        : ""
    }`,
    }),
  );
}

// 4. Config reference page generated from schema/config.schema.json
const schemaProps = Object.entries(configSchema.properties ?? {}).filter(([k]) => k !== "$schema");
writePage(
  "/config/",
  layout({
    title: "Configuration (shipcard.config.json) | shipcard",
    description:
      "Configure shipcard with shipcard.config.json or package.json#shipcard: default targets, siteUrl, baselines, platform rules, and per-path warning overrides.",
    canonicalPath: "/config/",
    activeNav: "config",
    jsonLd: {
      "@context": "https://schema.org",
      "@type": "TechArticle",
      headline: "shipcard configuration reference",
      url: absUrl("/config/"),
    },
    body: `
    <h1>Configuration</h1>
    <p class="lead">Put project defaults in <code>shipcard.config.json</code> or a <code>"shipcard"</code> field in <code>package.json</code>. Both the CLI and the MCP <code>audit_site</code> tool load it automatically, and CLI flags always take precedence.</p>

    <section class="section">
      <h2>Starter config</h2>
      <p>Scaffold one tailored to your framework with <code>npx @otterolie/shipcard init --config --ci</code>, or inspect the merged settings with <code>npx @otterolie/shipcard --print-config</code>:</p>
      <pre class="code"><code>${esc(
        JSON.stringify(
          {
            $schema: absUrl("/schema/config.schema.json"),
            target: "./dist",
            siteUrl: "https://acme.dev",
            offline: true,
            failOn: "fail",
            ignore: ["404.html"],
            platforms: { require: ["pinterest"] },
            overrides: [{ files: ["/legal/**"], suppress: ["jsonld-missing"] }],
          },
          null,
          2,
        ),
      )}</code></pre>
      <p>Hosted JSON Schema: <a href="${esc(href("/schema/config.schema.json"))}"><code>${esc(absUrl("/schema/config.schema.json"))}</code></a></p>
    </section>

    <section class="section">
      <h2>Options</h2>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Key</th><th>Type</th><th>Description</th></tr></thead>
          <tbody>
            ${schemaProps
              .map(([key, def]) => {
                const typeLabel = def.enum ? def.enum.map((v) => `"${v}"`).join(" | ") : def.type ?? "object";
                return `<tr>
              <td><code>${esc(key)}</code></td>
              <td><code>${esc(typeLabel)}</code></td>
              <td>${esc(def.description ?? "")}</td>
            </tr>`;
              })
              .join("\n            ")}
          </tbody>
        </table>
      </div>
    </section>`,
  }),
);

// 5. JSON & MCP page
writePage(
  "/json/",
  layout({
    title: "AI agents, MCP server & JSON output | shipcard",
    description:
      "Connect the built-in shipcard MCP server or call --brief JSON for grouped actions, framework source-file mapping, image specs, and regression baselines.",
    canonicalPath: "/json/",
    activeNav: "json",
    jsonLd: {
      "@context": "https://schema.org",
      "@type": "TechArticle",
      headline: "Using shipcard with AI coding agents and MCP",
      url: absUrl("/json/"),
    },
    body: `
    <h1>AI agents, MCP &amp; JSON output</h1>
    <p class="lead">Use the built-in zero-dependency MCP server (<code>shipcard mcp</code>) or compact <code>--brief</code> JSON so coding agents fix the right source files on the first try.</p>

    <section class="section">
      <h2>Connect the MCP server</h2>
      <pre class="code"><code>{
  "mcpServers": {
    "shipcard": {
      "command": "npx",
      "args": ["-y", "@otterolie/shipcard", "mcp"]
    }
  }
}</code></pre>
      <p>Available tools: <code>audit_site</code>, <code>audit_url</code>, <code>check_image</code>, <code>explain_code</code>, <code>compare_reports</code>, <code>generate_og_image</code>, and <code>generate_llms_txt</code>. Or install everything in one command with <code>npx @otterolie/shipcard init --all</code> or the Claude Code plugin:</p>
      <pre class="code"><code>claude plugin marketplace add otterolie/shipcard
claude plugin install shipcard@shipcard</code></pre>
    </section>

    <section class="section">
      <h2>CLI agent workflow</h2>
      <pre class="code"><code># Write compact JSON report to disk, print a 1-line summary to stdout
npx @otterolie/shipcard . --offline --brief --failures-only --output shipcard.json

# Verify a new or resized og:image asset
npx @otterolie/shipcard check-image public/og.png --json

# Compare before and after fixing
npx @otterolie/shipcard . --offline --brief --failures-only --compare shipcard.json --fail-on fail</code></pre>
    </section>

    <section class="section">
      <h2>Published JSON Schemas</h2>
      <ul>
        <li><a href="${esc(href("/schema/brief.schema.json"))}"><code>brief.schema.json</code></a> — compact <code>--brief</code> report contract (<code>schemaVersion: "1"</code>)</li>
        <li><a href="${esc(href("/schema/report.schema.json"))}"><code>report.schema.json</code></a> — full <code>--json</code> report contract</li>
        <li><a href="${esc(href("/schema/config.schema.json"))}"><code>config.schema.json</code></a> — <code>shipcard.config.json</code> schema with every warning code</li>
      </ul>
    </section>`,
  }),
);

// 6. robots.txt, sitemap.xml, llms.txt
fs.writeFileSync(
  path.join(OUT, "robots.txt"),
  `User-agent: *\nAllow: /\n\nSitemap: ${absUrl("/sitemap.xml")}\n`,
  "utf8",
);

const sitemapXml = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
  ...sitemapPaths.map((p) => `  <url><loc>${esc(absUrl(p))}</loc></url>`),
  "</urlset>",
  "",
].join("\n");
fs.writeFileSync(path.join(OUT, "sitemap.xml"), sitemapXml, "utf8");

const llmsTxt = [
  "# shipcard",
  "",
  "> CLI, Node library, and stdio MCP server that audits Open Graph and X/Twitter link cards plus search/AI discoverability (robots.txt, sitemap, llms.txt, JSON-LD) from built HTML before you deploy.",
  "",
  "Run locally with `npx @otterolie/shipcard ./dist --offline` or connect the MCP server with `npx -y @otterolie/shipcard mcp`. Two runtime dependencies (`htmlparser2`, `image-size`), Node 22+.",
  "",
  "## Documentation",
  "",
  `- [Overview](${absUrl("/")}): install, quickstart, and platform preview screenshot`,
  `- [Warning codes (${codeEntries.length})](${absUrl("/codes/")}): every code with severity, cause, and fix`,
  `- [Configuration](${absUrl("/config/")}): shipcard.config.json reference and overrides`,
  `- [AI agents & MCP](${absUrl("/json/")}): MCP tools, --brief JSON workflow, and hosted schemas`,
  "",
  "## JSON Schemas",
  "",
  `- [config.schema.json](${absUrl("/schema/config.schema.json")})`,
  `- [brief.schema.json](${absUrl("/schema/brief.schema.json")})`,
  `- [report.schema.json](${absUrl("/schema/report.schema.json")})`,
  "",
].join("\n");
fs.writeFileSync(path.join(OUT, "llms.txt"), llmsTxt, "utf8");

console.log(`Built ${sitemapPaths.length} docs pages in ${path.relative(ROOT, OUT)}/ (${SITE_URL})`);

function styles() {
  return `
:root {
  --bg: #ffffff;
  --surface: #f8fafc;
  --text: #0f172a;
  --muted: #475569;
  --border: #e2e8f0;
  --accent: #0f172a;
  --link: #0369a1;
  --err: #b91c1c;
  --err-bg: #fee2e2;
  --warn: #a16207;
  --warn-bg: #fef9c3;
  --info: #1d4ed8;
  --info-bg: #dbeafe;
  --mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  --sans: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
}
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; background: var(--bg); color: var(--text); font: 15px/1.6 var(--sans); }
a { color: var(--link); text-decoration: none; }
a:hover { text-decoration: underline; }
code { font-family: var(--mono); font-size: 0.9em; background: #f1f5f9; padding: 1px 5px; border-radius: 4px; }
pre.code { background: #0f172a; color: #e2e8f0; padding: 14px 16px; border-radius: 8px; overflow-x: auto; font: 13px/1.55 var(--mono); margin: 12px 0; }
pre.code code { background: none; padding: 0; color: inherit; font-size: inherit; }
.wrap { max-width: 980px; margin: 0 auto; padding: 0 20px; }
.topbar { border-bottom: 1px solid var(--border); background: var(--bg); position: sticky; top: 0; z-index: 10; }
.topbar-inner { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; min-height: 56px; padding-top: 8px; padding-bottom: 8px; }
.brand { display: inline-flex; align-items: center; gap: 8px; font-weight: 700; color: var(--text); font-size: 16px; }
.brand:hover { text-decoration: none; }
.mark { display: inline-grid; place-items: center; width: 26px; height: 26px; border-radius: 6px; background: var(--text); color: #fff; font: 700 12px var(--mono); }
.ver { font: 500 12px var(--mono); color: var(--muted); }
.nav { display: flex; flex-wrap: wrap; gap: 14px; font-size: 14px; }
.nav a { color: var(--muted); font-weight: 500; }
.nav a[aria-current="page"], .nav a:hover { color: var(--text); text-decoration: none; }
.main { padding: 36px 20px 64px; }
h1 { font-size: clamp(28px, 4vw, 38px); line-height: 1.15; letter-spacing: -0.025em; margin: 0 0 12px; }
h2 { font-size: 20px; letter-spacing: -0.015em; margin: 0 0 10px; }
.lead { font-size: 17px; color: var(--muted); max-width: 72ch; margin: 0 0 20px; }
.hero { margin-bottom: 28px; }
.hero-links { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 16px; }
.btn { display: inline-block; padding: 8px 14px; border-radius: 7px; border: 1px solid var(--border); font-weight: 600; font-size: 14px; color: var(--text); background: var(--bg); }
.btn:hover { background: var(--surface); text-decoration: none; }
.btn-primary { background: var(--text); color: #fff; border-color: var(--text); }
.btn-primary:hover { background: #1e293b; color: #fff; }
.preview-frame { margin: 28px 0 36px; border: 1px solid var(--border); border-radius: 10px; overflow: hidden; background: var(--surface); }
.preview-frame img { display: block; width: 100%; height: auto; }
.preview-frame figcaption { padding: 10px 14px; font-size: 13px; color: var(--muted); border-top: 1px solid var(--border); }
.grid-3 { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 16px; margin: 28px 0; }
.box { border: 1px solid var(--border); border-radius: 8px; padding: 16px 18px; background: var(--surface); }
.box h2 { font-size: 16px; margin-bottom: 6px; }
.box p { margin: 0; color: var(--muted); font-size: 14px; }
.section { margin-top: 36px; }
.code-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 12px; }
.code-card { display: block; border: 1px solid var(--border); border-radius: 8px; padding: 14px; color: var(--text); background: var(--bg); }
.code-card:hover { border-color: #94a3b8; text-decoration: none; }
.code-card-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 6px; }
.code-card p { margin: 0; font-size: 13px; color: var(--muted); }
.sev { font: 600 11px var(--mono); padding: 2px 7px; border-radius: 999px; text-transform: uppercase; letter-spacing: 0.03em; }
.sev-error { color: var(--err); background: var(--err-bg); }
.sev-warning { color: var(--warn); background: var(--warn-bg); }
.sev-info { color: var(--info); background: var(--info-bg); }
.filter-bar { margin: 16px 0 24px; }
.filter-bar input { width: 100%; max-width: 460px; padding: 9px 12px; font: 14px var(--sans); border: 1px solid var(--border); border-radius: 7px; }
.table-wrap { overflow-x: auto; border: 1px solid var(--border); border-radius: 8px; }
table { width: 100%; border-collapse: collapse; font-size: 14px; }
th, td { text-align: left; padding: 10px 12px; border-bottom: 1px solid var(--border); vertical-align: top; }
th { background: var(--surface); font-size: 12px; text-transform: uppercase; letter-spacing: 0.04em; color: var(--muted); }
tbody tr:last-child td { border-bottom: none; }
.crumb { font-size: 13px; color: var(--muted); margin: 0 0 10px; }
.code-title { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; margin-bottom: 18px; }
.code-title h1 { margin: 0; }
.callout { border: 1px solid var(--border); border-radius: 8px; padding: 18px 20px; background: var(--surface); }
.callout h2 { font-size: 14px; text-transform: uppercase; letter-spacing: 0.04em; color: var(--muted); margin-top: 0; }
.callout h2:not(:first-child) { margin-top: 16px; }
.callout p { margin: 0; font-size: 15px; }
.rel-list { padding-left: 18px; }
.rel-list li { margin: 6px 0; }
.footer { border-top: 1px solid var(--border); padding: 20px 0; font-size: 13px; color: var(--muted); }
.footer-inner { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 10px; }
`;
}
