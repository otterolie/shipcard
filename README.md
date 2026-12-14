# shipcard

Catch broken social link previews and crawler blocks before you deploy.

`shipcard` reads your built HTML, loads the actual `og:image` files, simulates link cards across eleven platforms, scores each page out of 100, and checks `robots.txt`, your sitemap, `llms.txt`, meta robots, and JSON-LD. Every issue comes with the fix, usually a `<meta>` tag ready to paste into `<head>`.

```bash
npx @otterolie/shipcard ./dist --offline
```

![shipcard --preview showing link cards across platforms](https://otterolie.github.io/shipcard/shipcard-preview.png)

Works on a build folder, a single `.html` file, stdin, a live URL, or a sitemap. No browser, no uploads, two runtime dependencies (`htmlparser2` and `image-size`), Node 22+.

Docs, warning-code reference, and hosted JSON schemas: **[otterolie.github.io/shipcard](https://otterolie.github.io/shipcard/)**

## Why

Link previews break silently. A relative `og:image`, a leftover `<title>Vite App</title>`, a 400px thumbnail, or a `robots.txt` rule blocking `OAI-SearchBot` passes every unit test and only shows up after someone pastes your link in Slack, LinkedIn, or X.

`shipcard` audits the built HTML that crawlers actually fetch, locally in milliseconds (1,000 pages in ~130 ms), before anything hits production.

## Usage

```bash
# Audit your build folder using local images (no remote fetches)
npx @otterolie/shipcard ./dist --offline

# Generate an HTML preview page mocking up all 11 platforms
npx @otterolie/shipcard ./dist --offline --preview

# Preview safe tag patches for static HTML without modifying files (drop --dry-run to apply)
npx @otterolie/shipcard fix ./dist --dry-run

# Audit a live site from its sitemap after deploying
npx @otterolie/shipcard https://example.com/sitemap.xml

# Or install locally
npm i -D @otterolie/shipcard
```

When pointed at `.`, `shipcard` automatically looks inside common build folders (`dist`, `out`, `build`, `public`, `.output`, `export`), handles split client/server output, skips `<meta http-equiv="refresh">` redirect stubs, and collapses repetitive sibling routes in terminal output (pass `--verbose` to expand).

## Example output

```text
$ npx @otterolie/shipcard ./dist --offline

shipcard

Target: ./dist
Pages: 3 (2 pass, 0 warn, 1 fail)
Score: 84/100 (min 53) (Warn)

Pages:
✕ /blog/launch.html  53    Fail
✓ /index.html        100   Pass
✓ /pricing.html      100   Pass

Site issues:
  • 2 pages share the same title: "shipcard: check link previews before you deploy"
    /index.html, /pricing.html

/blog/launch.html
Issues:
  • og:title is missing.
  • og:description is missing.
  • The title "Vite App" looks like template text.
  • twitter:card is missing.
  • og:image is relative ("/blog/cover.png"). Use an absolute https:// URL in production.
  • og:image is 800x400. Recommended: 1200x630.
  • og:image:alt is missing.
  • The page has no JSON-LD structured data.
Fixes (53 → 100, +47):
  +10  Add og:description                      <meta property="og:description" content="[What this page offers, 50-2…
  +10  Resize og:image to at least 1200x630    Meta, LinkedIn, and X expect at least 1200x630 (1.91:1) for large car…
  +10  Use an absolute URL for og:image        <meta property="og:image" content="https://shipcard.example/blog/cove…
   +7  Add og:title                            <meta property="og:title" content="[Page title, 10-70 characters]">
   +5  Add twitter:card                        <meta name="twitter:card" content="summary_large_image">
   +5  Rewrite the card title and description  The title "Vite App" looks like template text.
    ·  Add og:image:alt                        <meta property="og:image:alt" content="[What the image shows]">

Discoverability (search and AI):
  ✓ robots.txt   ✓ sitemap   ✕ llms.txt   ✕ search and AI crawlers allowed
  •  robots.txt blocks OAI-SearchBot (OpenAI), so the site can't appear in ChatGPT search results.
      Allow these crawlers in robots.txt if the site should appear in their answers.
  •  No /llms.txt was found.
```

## AI agents & MCP

Coding agents shouldn't have to guess why a shared link broke or grep the whole repo for `<head>`. `shipcard` detects the framework (Next.js App/Pages Router, Astro, Vite, Nuxt, SvelteKit, Remix, Hugo, Eleventy), maps built routes back to the repo source files, groups fixes by score impact, and ships a zero-dependency MCP server.

### Set up a repo

```bash
# Add .mcp.json, .agents/skills/shipcard/SKILL.md, and an AGENTS.md note
npx @otterolie/shipcard init --all

# Scaffold shipcard.config.json and .github/workflows/shipcard.yml
npx @otterolie/shipcard init --config --ci

# Or install the skill via the Agent Skills CLI
npx skills add otterolie/shipcard

# Or install the Claude Code plugin (MCP server + agent skill)
claude plugin marketplace add otterolie/shipcard
claude plugin install shipcard@shipcard
```

### Built-in MCP server

Add `shipcard mcp` to `.mcp.json`, Claude Code, Cursor, or Antigravity:

```json
{
  "mcpServers": {
    "shipcard": {
      "command": "npx",
      "args": ["-y", "@otterolie/shipcard", "mcp"]
    }
  }
}
```

Tools: `audit_site` (auto-loads `shipcard.config.json`), `audit_url`, `check_image`, `explain_code`, and `compare_reports`. Also listed on [Glama](https://glama.ai/mcp/servers/otterolie/shipcard):

[![shipcard MCP server](https://glama.ai/mcp/servers/otterolie/shipcard/badges/card.svg)](https://glama.ai/mcp/servers/otterolie/shipcard)

### Agent CLI loop (`--brief`)

```bash
# Built static or SSG site (writes full brief to disk, prints a 1-line JSON summary to stdout)
npx @otterolie/shipcard . --offline --brief --failures-only --output shipcard.json

# SSR app running locally (e.g. Next.js App Router)
npx @otterolie/shipcard http://localhost:3000 --site-url https://acme.dev --brief

# Verify an og:image right after generating or resizing it
npx @otterolie/shipcard check-image public/og.png --json

# Look up any warning code
npx @otterolie/shipcard explain og-image-too-small --json

# Confirm score gains and zero regressions after editing
npx @otterolie/shipcard . --offline --brief --failures-only --compare shipcard.json
```

- Every issue has a stable `code` and one-line `hint` ([warning codes reference](https://otterolie.github.io/shipcard/codes/)).
- `--brief` returns `schemaVersion`, detected `framework` + `sourceFiles`, grouped `actions` (with framework-specific `how` steps for creating `og:image`), and `imageSpec` whenever an image is missing or invalid.
- Bracketed placeholders in snippets (`[Page title, 10-70 characters]`, `[your-domain.com]`) fail the audit if left in HTML, so an agent can't ship them by mistake.
- Exit codes: `0` ok, `1` gate failed (or `check-image` errors), `2` could not run (emits JSON `{ error: { code, message, hint } }`).

Ships with [skills/shipcard/SKILL.md](https://github.com/otterolie/shipcard/blob/main/skills/shipcard/SKILL.md), [.claude-plugin/plugin.json](https://github.com/otterolie/shipcard/blob/main/.claude-plugin/plugin.json), [server.json](https://github.com/otterolie/shipcard/blob/main/server.json), [schema/](https://github.com/otterolie/shipcard/tree/main/schema), [llms.txt](https://otterolie.github.io/shipcard/llms.txt), and [docs/json-output.md](https://github.com/otterolie/shipcard/blob/main/docs/json-output.md).

## CI & config

```bash
# Fail if any page fails (usually better than --fail-below, which can hide one broken page)
npx @otterolie/shipcard ./dist --offline --fail-on fail

# Baseline mode: stay quiet on legacy warnings, fail only on new issues or score drops
npx @otterolie/shipcard ./dist --offline --baseline shipcard-baseline.json --update-baseline
npx @otterolie/shipcard ./dist --offline --baseline shipcard-baseline.json

# GitHub Actions annotations, Code Scanning SARIF, or an updating PR comment
npx @otterolie/shipcard ./dist --offline --format github --fail-on fail
npx @otterolie/shipcard ./dist --offline --format sarif --output shipcard.sarif
npx @otterolie/shipcard ./dist --offline --format markdown --baseline shipcard-baseline.json
```

Put project defaults in `shipcard.config.json` (or a `"shipcard"` block in `package.json`). CLI flags always override config, and `shipcard --print-config` prints the merged result:

```json
{
  "$schema": "./node_modules/@otterolie/shipcard/schema/config.schema.json",
  "target": "./dist",
  "siteUrl": "https://acme.dev",
  "offline": true,
  "failOn": "fail",
  "ignore": ["404.html"],
  "platforms": { "require": ["pinterest"] },
  "overrides": [{ "files": ["/legal/**"], "suppress": ["jsonld-missing"] }]
}
```

### Before the site is live

If your HTML already has production image URLs like `https://acme.dev/og.png`, `shipcard` resolves the same path against your local build folder and checks that file directly. Pass `--offline` before deploying so remote URLs not in the folder aren't fetched live, then re-run without `--offline` after deploying.

## What it checks

**Social cards**
- Missing or duplicate `og:title`, `og:description`, `og:image`, `twitter:card`, and canonical link
- Leftover template copy (`Vite App`, `Home`, `Untitled`), placeholder domains/brackets, and text too short or too long for cards
- Relative, `localhost`, plain `http://`, or `data:` URLs in `og:url`, canonical, and image tags
- Missing, unreadable, SVG, AVIF, oversized (>5 MB), undersized (<1200x630), or off-ratio (far from 1.91:1) images, plus `og:image:width`/`height` mismatches
- Assets missing from the scanned folder that exist in a sibling folder (wrong build folder)
- Social tags placed past 50 KB into the HTML where some crawlers stop reading
- Duplicate titles or descriptions across pages

**Search & AI discoverability** (never changes the card score; disable with `--no-discovery`)
- `robots.txt` parsed per RFC 9309 against search and AI crawlers: blocking citation/search bots (`Googlebot`, `Bingbot`, `OAI-SearchBot`, `ChatGPT-User`, `Claude-SearchBot`, `PerplexityBot`, ...) warns; blocking training-only bots (`GPTBot`, `ClaudeBot`, `Google-Extended`, `CCBot`, ...) is reported as info
- Sitemap presence via `robots.txt` `Sitemap:` directives or `/sitemap.xml`
- `/llms.txt` presence and [llmstxt.org](https://llmstxt.org) structure
- Per-page `noindex` / `nosnippet` / `noai` directives, invalid or missing JSON-LD, and missing `<html lang>`

## Scoring & platforms

Each page starts with 100 points across 11 checks:

| Check | Points |
| --- | ---: |
| `og:title` (partial credit if only `<title>` exists) | 15 |
| `og:description` (partial credit if only meta description exists) | 10 |
| `og:image` present | 15 |
| Image loads as PNG, JPEG, or WebP (partial credit for AVIF) | 15 |
| Image at least 1200x630 | 10 |
| Image aspect ratio near 1.91:1 | 5 |
| `og:url`, canonical, and image URLs are absolute `https://` | 10 |
| Valid `twitter:card` (partial credit for `summary` with a large image) | 5 |
| Title and description quality (template text fails; odd lengths get partial credit) | 5 |
| Canonical link | 5 |
| No duplicate core tags | 5 |

- **90-100** pass, **70-89** warn, **<70** fail. Any error-level warning stops a page from passing regardless of score.
- Checks that cannot run (images under `--no-images` or remote images under `--offline`) are excluded from the denominator rather than counted as failures; `coverage` reports what share of the 100 points ran.
- `noindex` pages are excluded from multi-page summary scores while still checking any tags that are present.

**Simulated platforms (11):** Meta (Facebook / Instagram), LinkedIn, X, Pinterest, Slack, Discord, WhatsApp, Telegram, Bluesky, Mastodon, and iMessage.

Worth knowing:
- **X** requires `twitter:card` (`summary_large_image` for a large card).
- **LinkedIn** reads Open Graph only and caches previews for ~7 days (refresh in Post Inspector).
- **WhatsApp** often drops preview images over 600 KB.
- **Discord** shows a full-width image only with `twitter:card="summary_large_image"`.
- **Pinterest** prefers tall 2:3 images (~1000x1500; reported as info unless opted in via `platforms.require`).

## CLI reference

| Flag | Description |
| --- | --- |
| `--json` | Full report as JSON with fixes and grouped `actions` |
| `--brief` | Compact JSON for agents: `framework` + `sourceFiles`, issues with hints, `imageSpec`, and grouped `actions` |
| `--format <name>` | `terminal`, `json`, `brief`, `sarif` (2.1.0), `github` (workflow annotations), or `markdown` (PR comment) |
| `--config <file>` | Path to `shipcard.config.json` (auto-loads `shipcard.config.json` or `package.json#shipcard` if present) |
| `--print-config` | Print merged config (file + CLI flags) as JSON and exit |
| `--site-url <url>` | Intended production origin (host inference & mapping production images on `localhost` dev servers) |
| `--compare <file>` | Diff current run against a previous `--json` or `--brief` report |
| `--baseline <file>` | Exit 1 only on new issues or score drops compared to a saved report |
| `--update-baseline` | Write the current audit snapshot to `--baseline` (default `shipcard-baseline.json`) |
| `--fail-below <n>` | Exit 1 if mean score is below `n` (0-100) |
| `--fail-on <warn\|fail>` | Exit 1 if any scored page has status `warn` or `fail` |
| `--offline` | Check local files only; never fetch remote images or discovery files |
| `--no-images` | Skip image loading and dimension checks |
| `--no-discovery` | Skip `robots.txt`, sitemap, `llms.txt`, meta robots, and JSON-LD checks |
| `--ignore <pattern>` | Skip matching logical paths or basenames (repeatable) |
| `--include-redirects` | Include `<meta http-equiv="refresh">` redirect stubs |
| `--failures-only` | Hide passing pages in terminal, `--brief`, and `--json` output |
| `--verbose` | Expand collapsed path-pattern rows in terminal output |
| `--sitemap` | Treat a URL target as an XML sitemap even if it doesn't end in `.xml` |
| `--max-pages <n>` | Cap pages audited (default `50` for sitemaps, unlimited for folders) |
| `--concurrency <n>` | Parallel page audits (default `8` folders, `5` sitemaps) |
| `--timeout <ms>` | Network timeout in milliseconds |
| `--preview [file]` | Write an HTML page mocking up every platform's card (default `shipcard-preview.html`) |
| `--embed` | With `--preview`, inline local images as data URIs |
| `--output <file>` | Write the full report to disk and print a one-line summary to stdout |
| `--watch` | Re-run when files in a local folder change |
| `-h, --help` / `-V, --version` | Show help or version |

Subcommands: `fix [target]`, `mcp`, `init [dir]`, `explain [code]`, `check-image <path|url>`.

## Library API

```ts
import fs from "node:fs/promises";
import { audit, applyFixes, fixesForPage, renderTerminal, toBriefReport } from "@otterolie/shipcard";

const report = await audit("./dist", { offline: true, ignore: ["404.html"] });
console.log(renderTerminal(report, { failuresOnly: true }));

const brief = toBriefReport(report);

// Splice suggested tag fixes straight into static HTML
const page = report.pages[0];
const html = await fs.readFile(page.source, "utf8");
await fs.writeFile(page.source, applyFixes(html, fixesForPage(page, report)));
```

Exports:
- Auditors: `audit`, `auditHtml`, `auditUrl`, `auditFolder`, `auditSitemap`, `parseSitemapXml`
- Analysis: `extractMeta`, `scorePage`, `validateImage`, `assessImage`, `platformPreviews`
- Renderers: `renderTerminal`, `renderPreviewHtml`, `toJsonReport`, `toBriefReport`, `renderSarif`, `renderGithubAnnotations`, `renderPrComment`
- Diffs & baselines: `compareReports`, `evaluateBaseline`, `renderDiffSummary`, `renderBaselineSummary`
- Fixes, config & frameworks: `fixesForPage`, `fixBundle`, `applyFixes`, `fixSite`, `unifiedDiff`, `loadConfig`, `validateConfig`, `detectFramework`, `ogImageHint`, `sourceFilesForPage`
- Discoverability: `parseRobotsTxt`, `isAllowed`, `checkSite`, `checkPageSignals`, `discoverSite`, `llmsTxtProblems`
- Agents & MCP: `initAgentSetup`, `runMcpServer`, `handleMcpMessage`, `MCP_TOOLS`
- Catalogues & constants: `CODES`, `lookupCode`, `CRAWLERS`, `PLATFORMS`, `OUTPUT_FORMATS`, plus TypeScript types for every report object

## Limits

- Reads static HTML only; tags injected solely by client-side JavaScript are not seen (and SPA shells without OG tags are flagged).
- Platform previews track documented card rules, which platforms adjust occasionally.
- `robots.txt` is currently tested against `/`, not every individual route.

## Contributing

See [AGENTS.md](https://github.com/otterolie/shipcard/blob/main/AGENTS.md) for the codebase layout and conventions, [ROADMAP.md](https://github.com/otterolie/shipcard/blob/main/ROADMAP.md) for what's planned, and [CHANGELOG.md](https://github.com/otterolie/shipcard/blob/main/CHANGELOG.md) for release history.

## License

MIT
