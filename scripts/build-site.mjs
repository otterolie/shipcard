// Generates the static documentation site into ./site-dist from src/codes.ts,
// schema/*.json, package.json, and docs/*.png. Zero extra dependencies.
// Run with `npm run build:site` (or `SITE_BASE_URL=... node scripts/build-site.mjs`).
import crypto from "node:crypto";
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
// A content hash in image URLs makes social apps and browsers fetch a changed image.
const versioned = (asset) =>
  `${asset}?v=${crypto.createHash("sha256").update(fs.readFileSync(path.join(ROOT, "docs", asset))).digest("hex").slice(0, 8)}`;
const OG_IMAGE_URL = `${SITE_URL}/${versioned("og.png")}`;

const configSchema = JSON.parse(fs.readFileSync(path.join(ROOT, "schema/config.schema.json"), "utf8"));

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

// Copy static assets and published JSON schemas
for (const asset of ["og.png", "shipcard-preview.png", "logo.svg", "logo.png"]) {
  fs.copyFileSync(path.join(ROOT, "docs", asset), path.join(OUT, asset));
}
fs.cpSync(path.join(ROOT, "scripts/fonts"), path.join(OUT, "fonts"), { recursive: true });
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

function layout({ title, description, canonicalPath, jsonLd, activeNav, front, body }) {
  const safeTitle = clampTitle(title);
  const safeDesc = clampDesc(
    description,
    "Checked automatically by shipcard CLI and MCP server before you deploy.",
  );
  const url = absUrl(canonicalPath);
  const nav = [
    { id: "home", label: "Overview", to: "/" },
    { id: "codes", label: "Warning codes", to: "/codes/" },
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
  <meta name="theme-color" content="#0b4635">
  <link rel="preload" href="${esc(href("/fonts/rethink-sans-latin.woff2"))}" as="font" type="font/woff2" crossorigin>
  <style>${styles()}</style>
</head>
<body>
  <div class="front">
    <header class="wrap topbar">
      <a class="brand" href="${esc(href("/"))}">shipcard</a>
      <nav class="nav" aria-label="Primary">
        ${nav.map((n) => `<a href="${esc(href(n.to))}"${activeNav === n.id ? ' aria-current="page"' : ""}>${esc(n.label)}</a>`).join("\n        ")}
        <a href="https://shipcard.blendlines.com/">Live checker</a>
        <a href="https://github.com/otterolie/shipcard">GitHub</a>
        <a href="https://www.npmjs.com/package/@otterolie/shipcard">npm</a>
      </nav>
    </header>
    <div class="wrap intro">
${front}
    </div>
  </div>
  <main class="wrap main">
${body}
  </main>
  <footer class="footer">
    <div class="wrap footer-inner">
      <span>@otterolie/shipcard v${esc(VERSION)} · MIT license · Node 22+ · 2 runtime dependencies</span>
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

const SEVERITY_ICONS = { error: "M4 4l8 8M12 4l-8 8", warning: "M8 3v6M8 12.2v.3", info: "M8 7v6M8 3.7v.3" };

function severity(level) {
  return `<span class="sev sev-${level}"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="${SEVERITY_ICONS[level]}"/></svg>${level}</span>`;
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
    front: `
      <div class="hero">
        <div>
          <h1>Catch broken link cards before you deploy</h1>
          <p class="lead"><code>shipcard</code> reads your built HTML, checks the real <code>og:image</code> files, simulates link previews on ${PLATFORMS.length} platforms, and checks <code>robots.txt</code>, sitemaps, <code>llms.txt</code>, and JSON-LD. No browser, no uploads, two runtime dependencies.</p>
          <pre class="code" tabindex="0"><code>npx @otterolie/shipcard ./dist --offline</code></pre>
          <div class="hero-links">
            <a class="btn" href="https://shipcard.blendlines.com/">Try it on a live URL</a>
            <a href="${esc(href("/json/"))}">Set up for AI agents</a>
            <a href="${esc(href("/config/"))}">Configure it</a>
          </div>
        </div>
        <div class="cards" role="img" aria-label="Two link cards for the same site: one with only the title Vite App, and one with an image and a real title">
          <div class="card card-bare"><p class="card-host">your-site.com</p><p class="card-title">Vite App</p></div>
          <div class="card card-good"><div class="card-art">Your launch</div><p class="card-host">your-site.com</p><p class="card-title">A card worth clicking</p></div>
        </div>
      </div>`,
    body: `
    <figure class="preview-frame">
      <img src="${esc(href(`/${versioned("shipcard-preview.png")}`))}" width="1260" height="1180" alt="shipcard --preview HTML report showing social link card mockups across Meta, LinkedIn, X, Pinterest, Slack, and Discord" loading="eager">
      <figcaption>Generated locally with <code>npx @otterolie/shipcard ./dist --offline --preview</code>.</figcaption>
    </figure>

    <section class="grid-3">
      <article>
        <h2>Built output first</h2>
        <p>Audits <code>./dist</code>, <code>./out</code>, a single <code>.html</code> file, stdin, a live URL, or a sitemap. 1,000 offline pages finish in ~130 ms.</p>
      </article>
      <article>
        <h2>Made for coding agents</h2>
        <p>Ships a zero-dependency stdio MCP server (<code>shipcard mcp</code>), compact <code>--brief</code> JSON, framework source-file mapping, and an Agent Skill.</p>
      </article>
      <article>
        <h2>CI &amp; baselines</h2>
        <p>Output SARIF 2.1.0, GitHub Actions annotations, or an updating PR comment. Use <code>--baseline</code> so legacy warnings stay quiet while regressions fail CI.</p>
      </article>
    </section>

    <section class="section">
      <h2>Quick start</h2>
      <pre class="code" tabindex="0"><code># Check a build folder using local images (no remote fetches)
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
          <div class="code-card-head"><code>${esc(c)}</code>${severity(info.severity)}</div>
          <p>${esc(info.about)}</p>
        </a>`;
          })
          .join("\n        ")}
      </div>
      <p><a href="${esc(href("/codes/"))}">View all ${codeEntries.length} warning codes →</a></p>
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
    front: `
    <h1>Warning codes</h1>
    <p class="lead">Every issue in a <code>shipcard</code> report has a stable <code>code</code>, a <code>severity</code> (<code>error</code>, <code>warning</code>, or <code>info</code>), a specific message, and a concrete fix. Look up any code from the terminal with <code>npx @otterolie/shipcard explain &lt;code&gt;</code>.</p>`,
    body: `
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
              <td>${severity(item.severity)}</td>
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
            tr.hidden = !!q && !tr.dataset.search.includes(q);
          });
          document.querySelectorAll(".code-group").forEach((group) => {
            group.hidden = !group.querySelector("tbody tr:not([hidden])");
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
      front: `
      <p class="crumb"><a href="${esc(href("/codes/"))}">Warning codes</a> / <span>${esc(entry.group.title)}</span></p>
      <h1 class="code-name">${esc(entry.code)}</h1>
      <p class="lead">${esc(entry.about)}</p>`,
      body: `
    <section class="callout">
      <h2>How to fix it</h2>
      <p>${esc(entry.fix)}</p>
      <p class="callout-sev">Severity: ${severity(entry.severity)}</p>
    </section>

    <section class="section">
      <h2>Check your site locally</h2>
      <pre class="code" tabindex="0"><code># Audit a build folder before deploying
npx @otterolie/shipcard ./dist --offline

# Or look up this warning code from the CLI
npx @otterolie/shipcard explain ${esc(entry.code)}</code></pre>
    </section>

    <section class="section">
      <h2>Suppress on specific routes</h2>
      <p>If this rule does not apply to certain pages, suppress it in <code>shipcard.config.json</code>:</p>
      <pre class="code" tabindex="0"><code>${esc(suppressSnippet)}</code></pre>
    </section>

    ${
      related.length > 0
        ? `<section class="section">
      <h2>Related codes</h2>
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
    front: `
    <h1>Configuration</h1>
    <p class="lead">Put project defaults in <code>shipcard.config.json</code> or a <code>"shipcard"</code> field in <code>package.json</code>. Both the CLI and the MCP <code>audit_site</code> tool load it automatically, and CLI flags always take precedence.</p>`,
    body: `

    <section class="section">
      <h2>Starter config</h2>
      <p>Scaffold one tailored to your framework with <code>npx @otterolie/shipcard init --config --ci</code>, or inspect the merged settings with <code>npx @otterolie/shipcard --print-config</code>:</p>
      <pre class="code" tabindex="0"><code>${esc(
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
    front: `
    <h1>AI agents, MCP &amp; JSON output</h1>
    <p class="lead">Use the built-in zero-dependency MCP server (<code>shipcard mcp</code>) or compact <code>--brief</code> JSON so coding agents fix the right source files on the first try.</p>`,
    body: `

    <section class="section">
      <h2>Connect the MCP server</h2>
      <pre class="code" tabindex="0"><code>{
  "mcpServers": {
    "shipcard": {
      "command": "npx",
      "args": ["-y", "@otterolie/shipcard", "mcp"]
    }
  }
}</code></pre>
      <p>Available tools: <code>audit_site</code>, <code>audit_url</code>, <code>check_image</code>, <code>explain_code</code>, <code>compare_reports</code>, <code>generate_og_image</code>, and <code>generate_llms_txt</code>. Or install everything in one command with <code>npx @otterolie/shipcard init --all</code> or the Claude Code plugin:</p>
      <pre class="code" tabindex="0"><code>claude plugin marketplace add otterolie/shipcard
claude plugin install shipcard@shipcard</code></pre>
    </section>

    <section class="section">
      <h2>CLI agent workflow</h2>
      <pre class="code" tabindex="0"><code># Write compact JSON report to disk, print a 1-line summary to stdout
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

// Matches shipcard.blendlines.com: a green field holds the header and page intro,
// marigold marks the main action and the current page, and content sits on white.
function styles() {
  return `
@font-face { font-family: "Rethink Sans"; font-weight: 400 800; font-display: swap; src: url("${href("/fonts/rethink-sans-latin.woff2")}") format("woff2"); }
:root {
  --front: #0b4635; --front-deep: #07382a; --front-line: #3c7261; --on-front: #ffffff; --on-front-soft: #cfe5db;
  --lamp: #ffbd2e; --lamp-hover: #ffce62; --on-lamp: #0c2a21;
  --bg: #ffffff; --tint: #edf5f1; --line: #cddcd5; --ink: #0c2a21; --muted: #4a6359; --link: #0b5c43;
  --warn: #875000; --fail: #b3261e; --code-bg: #0c2a21; --code-fg: #eaf4ef;
  --radius: 14px; --radius-sm: 9px;
  --mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  --sans: "Rethink Sans", system-ui, sans-serif;
  color-scheme: light;
}
*, *::before, *::after { box-sizing: border-box; }
body { margin: 0; min-height: 100svh; display: flex; flex-direction: column; background: var(--bg); color: var(--ink); font: 400 16px/1.55 var(--sans); -webkit-font-smoothing: antialiased; }
h1, h2, p, figure, ul { margin: 0; }
h1, h2 { text-wrap: balance; }
a { color: var(--link); text-underline-offset: 3px; }
a:hover { text-decoration-thickness: 2px; }
code { font-family: var(--mono); font-size: 0.88em; overflow-wrap: anywhere; }
[hidden] { display: none !important; }
::selection { background: var(--lamp); color: var(--on-lamp); }
:focus-visible { outline: 3px solid var(--link); outline-offset: 2px; border-radius: 4px; }
.front :focus-visible { outline-color: var(--lamp); }
.wrap { width: 100%; max-width: 1128px; margin-inline: auto; padding-inline: 24px; }

.front { overflow: hidden; background: var(--front); color: var(--on-front); }
.front a { color: inherit; }
.topbar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0 24px; padding-block: 14px; }
.brand { font-size: 26px; font-weight: 800; letter-spacing: -0.03em; text-decoration: none; }
.nav { display: flex; flex-wrap: wrap; margin-inline: -10px; font-weight: 600; }
.nav a { padding: 10px; text-decoration: none; }
.nav a:hover { text-decoration: underline; }
.nav a[aria-current="page"] { color: var(--lamp); }
.intro { padding-block: 36px 56px; }
h1 { font-size: 48px; font-weight: 800; line-height: 1.05; letter-spacing: -0.03em; }
.lead { max-width: 66ch; margin-top: 18px; color: var(--on-front-soft); font-size: 18px; }
.code-name { font-size: 40px; overflow-wrap: anywhere; }
.crumb { margin-bottom: 12px; color: var(--on-front-soft); }

.hero { display: grid; grid-template-columns: minmax(0, 1fr) 400px; gap: 64px; align-items: center; }
.front .code { margin-top: 28px; background: var(--front-deep); color: var(--on-front); font-size: 16px; }
.hero-links { display: flex; flex-wrap: wrap; align-items: center; gap: 12px 24px; margin-top: 20px; font-weight: 600; }
.front .btn { padding: 12px 20px; border-radius: var(--radius-sm); background: var(--lamp); color: var(--on-lamp); font-weight: 800; text-decoration: none; }
.front .btn:hover { background: var(--lamp-hover); }
.cards { display: grid; gap: 24px; }
.card { overflow: hidden; border-radius: var(--radius); background: #ffffff; color: #16191c; }
.card p { padding-inline: 18px; }
.card-host { padding-top: 12px; color: #5b6570; font-size: 15px; }
.card-title { padding-bottom: 14px; font-size: 19px; font-weight: 700; }
.card-bare, .card-bare .card-host { background: var(--front-deep); color: var(--on-front-soft); }
.card-good { box-shadow: 0 22px 64px -6px rgb(255 189 46 / 0.32); }
.card-art { display: grid; place-items: center; aspect-ratio: 1.91; background: var(--on-front-soft); color: var(--front); font-size: 52px; font-weight: 800; letter-spacing: -0.04em; }

.main { flex: 1; padding-block: 56px 80px; }
.main > :first-child { margin-top: 0; }
h2 { font-size: 26px; font-weight: 800; line-height: 1.15; letter-spacing: -0.025em; }
.section { margin-top: 56px; }
.section > p, .section > ul { max-width: 78ch; margin-top: 12px; }
.section > ul { padding-left: 20px; }
.section li + li { margin-top: 8px; }
pre.code { margin: 16px 0 0; padding: 16px 18px; overflow-x: auto; border-radius: var(--radius-sm); background: var(--code-bg); color: var(--code-fg); font: 14px/1.6 var(--mono); }
pre.code code { font-size: inherit; overflow-wrap: normal; }

.preview-frame img { display: block; width: 100%; height: auto; border: 1px solid var(--line); border-radius: var(--radius); }
.preview-frame figcaption { margin-top: 12px; color: var(--muted); }
.grid-3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 32px 40px; margin-top: 56px; }
.grid-3 h2 { font-size: 20px; letter-spacing: -0.02em; }
.grid-3 p { margin-top: 8px; color: var(--muted); }

.code-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); column-gap: 40px; margin-top: 20px; }
.code-card { display: block; padding-block: 16px; border-top: 1px solid var(--line); color: var(--ink); text-decoration: none; }
.code-card-head { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; }
.code-card-head code { font-weight: 600; }
.code-card:hover code { text-decoration: underline; text-underline-offset: 3px; }
.code-card p { margin-top: 4px; color: var(--muted); }
.sev { display: inline-flex; align-items: center; gap: 6px; font-weight: 600; white-space: nowrap; }
.sev-error { color: var(--fail); }
.sev-warning { color: var(--warn); }
.sev-info { color: var(--muted); }

.filter-bar input { width: 100%; max-width: 560px; height: 52px; padding: 0 16px; border: 1px solid var(--muted); border-radius: var(--radius-sm); background: var(--bg); color: var(--ink); font: 400 17px var(--sans); }
.filter-bar input::placeholder { color: var(--muted); opacity: 1; }
.table-wrap { margin-top: 14px; overflow-x: auto; }
table { width: 100%; table-layout: fixed; border-collapse: collapse; text-align: left; }
th { padding: 8px 20px 8px 0; color: var(--muted); font-weight: 600; }
td { padding: 12px 20px 12px 0; border-top: 1px solid var(--line); vertical-align: top; }
th:first-child { width: 32%; }
th:nth-child(2) { width: 18%; }
th:last-child, td:last-child { padding-right: 0; }

.callout { padding: 24px 28px; border-radius: var(--radius); background: var(--tint); }
.callout p { max-width: 72ch; margin-top: 8px; font-size: 18px; }
.callout .callout-sev { display: flex; gap: 8px; margin-top: 14px; color: var(--muted); font-size: 16px; }

.footer { background: var(--tint); color: var(--muted); }
.footer-inner { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 8px 32px; padding-block: 28px; }

@media (max-width: 960px) {
  .hero { grid-template-columns: minmax(0, 1fr); gap: 48px; }
  .cards { max-width: 400px; }
  .grid-3, .code-grid { grid-template-columns: minmax(0, 1fr); }
}
@media (max-width: 640px) {
  .wrap { padding-inline: 18px; }
  .nav { font-size: 15px; }
  .intro { padding-block: 20px 40px; }
  h1 { font-size: 36px; }
  .code-name { font-size: 30px; }
  .lead { font-size: 17px; }
  .front .code { font-size: 13px; }
  .main { padding-block: 40px 64px; }
  thead { display: none; }
  tr { display: block; padding-block: 12px; border-top: 1px solid var(--line); }
  td, td:first-child { display: block; width: auto; padding: 2px 0; border: 0; }
}
`;
}
