# Changelog

All notable changes to shipcard. Versions follow [semver](https://semver.org); while shipcard is below 1.0, a
minor version can change scores, output fields or flags, and those changes are listed under "Breaking".

## Unreleased

### Added

- **Config file (`shipcard.config.json` and `package.json#shipcard`)**: configure `target`, `siteUrl`, `ignore`,
  `failOn`, `failBelow`, `timeout`, `maxPages`, `offline`, `images`, `discovery`, `includeRedirects`, `failuresOnly`,
  `format`, `baseline`, `platforms` (`skip`, `require` — e.g. opt into Pinterest warnings), and per-path `overrides`
  (`files` + `suppress`). CLI flags override config, invalid keys exit 2 naming the bad key, and `--print-config`
  inspects the merged settings.
- **`shipcard fix [target] [--dry-run] [--json]`**: splices safe tag fixes into static HTML files via `applyFixes`,
  skips bracketed placeholders (`needs your copy`), refuses to write outside the target folder or overwrite files
  modified on disk, and prints unified diffs with `--dry-run`.
- **Published JSON schemas**: `schema/report.schema.json`, `schema/brief.schema.json`, and `schema/config.schema.json`
  shipped with the package and validated against real fixtures, plus a full warning-code fixture coverage test.
- **Framework-specific `og:image` creation guidance**: missing `og:image` fixes now explain the detected framework's
  idiomatic way to create or generate one (`app/opengraph-image.tsx` / `.png` in Next.js App Router, `nuxt-og-image` in
  Nuxt, `Astro.site` + `public/og.png` in Astro, `images` front matter in Hugo, `static/og.png` in SvelteKit, etc.) via
  `how` and `explain` in terminal, `--json`, and `--brief`.
- **Baselines (`--baseline <file>`, `--update-baseline`, and MCP `baselinePath`)**: compare against a saved report and
  exit 1 only on new issues or score drops (matched by page path and warning code), keeping legacy warnings quiet while
  reporting progress when old issues are fixed.
- **CI output formats (`--format sarif | github | markdown`)**: SARIF 2.1.0 for GitHub Code Scanning, inline
  `::error`/`::warning` GitHub Actions annotations mapped to detected framework source files, and a Markdown PR comment
  renderer (`renderPrComment` with `<!-- shipcard-report -->` marker and public `og:image` preview).
- **Claude Code marketplace manifest** (`.claude-plugin/marketplace.json`) for direct plugin installation.

### Changed

- `--output <file>` now writes the full report to disk and prints only a compact summary to stdout (one-line JSON in
  `--json`/`--brief` mode, one-line status otherwise) so large audits do not flood AI agent context windows.
- `compareReports` now includes platform-level warnings consistently when comparing full `AuditReport` and `BriefReport`
  objects.

## 0.6.3 - 2026-12-14

### Added

- `og-image-fetch-error` warning code (severity `warning`) for network-level failures (DNS, timeout, refused
  connection) when fetching a remote `og:image`, keeping them distinct from HTTP/missing-file errors
  (`og-image-not-found`) and skipping image checks instead of failing them.
- `summary.sitemapUrls` (and `summary.sitemapUrlsPartial` for sitemap indexes) plus a terminal notice when
  `--max-pages` stops a sitemap audit before every listed URL is audited.
- `summary.notScored` and `pages[].notScored` (`"noindex"`) for `noindex`/`none` pages excluded from multi-page
  summary scores.
- `SkippedPage` reason `"not-html"` and `NotHtmlError` (CLI error code `not-html`) for non-HTML responses.

### Changed

- **Non-HTML URLs in sitemaps are skipped** (anything other than `text/html` or `application/xhtml+xml`, such as
  `/llms.txt` or `.md` files) instead of failing as broken pages and skewing `summary.score` and `minScore`.
  Single-URL audits reject non-HTML responses with `not-html`.
- **`noindex` / `none` pages are no longer failed for missing card tags or missing canonical links**, and are left
  out of `summary.score`, `minScore`, and pass/warn/fail counts on folder and sitemap audits. They still keep the
  `meta-robots-noindex` notice, and any social tags they do declare (such as a broken `og:image`) are still checked.
- **Bare framework names (`Astro`, `Next.js`, `Nuxt`, `Remix`, `SvelteKit`, `Gatsby`)** now count as template text
  only when `og:title` is missing, and minimum title length in `src/limits.ts` is lowered from 10 to 3 characters so
  short brand titles pass the `content-quality` check. Multi-word starter titles ("Welcome to Astro",
  "Create Next App", "Vite + React") still fail.
- `pinterest-image-not-vertical` is now `info` instead of `warning` so healthy sites with 1200x630 images have no
  warning-level issues; the terminal platform table still shows the 2:3 note for Pinterest (and other info notes).
- Grouped `actions` in `--json` and `--brief` now separate missing-tag (`fix-og-image-combined`), unreachable-URL
  (`fix-og-image-unreachable`), and invalid-image (`fix-og-image-replace`) fixes, and key on fix `id` + `label`.

### Fixed

- Unreachable `og:image` fetches now report HTTP-specific reasons (401/403 CDN/WAF/hotlink block, 404/410 missing
  file, 429 rate limit, 5xx server error), only append the "not deployed yet" hint on local folder/file audits, and
  suggest fixing the URL (`fix-og-image-unreachable`) rather than adding a tag.
- Network fetch failures now surface the underlying `err.cause` (`ETIMEDOUT`, `ENOTFOUND`, `ECONNREFUSED`, and
  per-address `AggregateError` details) with an actionable hint across terminal errors, `--json` `error.message`,
  MCP errors, and image warnings. The CLI also raises Node's default happy-eyeballs attempt timeout to 1000 ms when
  left at the 250 ms default.

## 0.6.2 - 2026-12-02

### Changed

- Tightened MCP tool descriptions, `SKILL.md`, `llms.txt`, `README.md`, and the 1.0 roadmap for clearer agent guidance.

## 0.6.1 - 2026-12-02

### Added

- Official MCP Registry manifest (`server.json`) and `mcpName` (`io.github.otterolie/shipcard`) in `package.json`,
  plus automated GitHub OIDC publishing to `registry.modelcontextprotocol.io` in the release workflow.

## 0.6.0 - 2026-12-02

### Added

- **Built-in MCP server (`shipcard mcp`)**: zero-dependency stdio JSON-RPC 2.0 server exposing `audit_site`,
  `audit_url`, `check_image`, `explain_code`, and `compare_reports` for Claude Code, Cursor, Codex, and Antigravity.
- **Agent setup & packaging**: `shipcard init` (`.mcp.json`, `.agents/skills/shipcard/SKILL.md`, optional `AGENTS.md`),
  plus `.claude-plugin/plugin.json` for Claude Code plugins.
- **Framework detection & exact source-file mapping**: detects Next.js (App & Pages Router), Astro, Vite, Nuxt,
  SvelteKit, Remix/React Router, Hugo, and Eleventy, returning `framework` and resolved `sourceFiles` in `--brief` and
  `--json`.
- **New CLI subcommands & flags**: `shipcard explain [code]`, `shipcard check-image <path|url>`, `--site-url <url>`
  (for host inference and auditing `http://localhost:3000` dev servers), and `--compare <prev-report.json>` for
  before/after score and issue diffs.
- **SPA client-only shell detection (`spa-client-only-shell`)** and **placeholder URL guard (`placeholder-url`)**,
  plus `schemaVersion: "1"` and `imageSpec` in `--brief` output.
- Expanded search/AI crawler table (`Applebot`, `DuckDuckBot`, `Meta-ExternalFetcher`, `Amazonbot`), AI-bot meta
  robots directives, `og:image:secure_url`, and discoverability rendering in `--preview` HTML.

### Changed

- Project-root folder audits (`shipcard .`) now normalize `page.path` relative to the single detected build root so
  `discoverSite` finds `dist/robots.txt`, `sitemap.xml`, and `llms.txt` and canonical snippets never include `/dist/`.
- `--brief` and `--json` now group `actions` by fix id (avoiding per-page explosion on large sites), include site and
  discoverability actions, expose `coverage` and `signals` on `BriefPage`, and honor `--failures-only` and
  `--max-pages`.
- Unresolved host fallback in snippets now uses bracketed `[your-domain.com]` (flagged by `placeholder-url`) instead
  of silent `your-site.com`, and infers the host from `robots.txt`, `CNAME`, `astro.config.*`, `hugo.toml`, or
  `package.json#homepage`.
- CLI target now defaults to `.` when omitted.

### Fixed

- LinkedIn `rendersAsLarge` height check now uses `627` (matching the 1200x627 recommendation) instead of `200`.
- `discoverSite` now honors `--offline`, accepts `fetchImpl`, and uses the final redirected origin on URL audits.
- Bounded HTML downloads (`10 MB`) in `auditUrl` and `auditSitemap`.
- Terminal multi-page output now displays fixes for shared-only failing pages even when other pages have unique issues.

## 0.5.0 - 2026-12-01

### Breaking

- **Node 22 or newer.** Node 18 and 20 are end-of-life, and current vitest and image-size need 22.
- **Scores change.** A new `content-quality` check (5 points) fails template titles such as "Vite App" or "Home"
  and gives partial credit for titles outside 10-70 characters or descriptions outside 50-200. To make room,
  `production-urls` drops from 15 to 10 points. Re-check any `--fail-below` threshold after upgrading.
- **Exit code 2 for errors.** Bad arguments, a missing target or a write error now exit 2. A failed
  `--fail-below`/`--fail-on` gate still exits 1.
- **The CLI entry moved** to `dist/cli/main.js`. The `shipcard` command is unchanged; only scripts that called the
  file path directly need updating.

### Added

- **Search and AI discoverability checks**: robots.txt rules for search and AI crawlers (blocking ChatGPT, Claude,
  Perplexity or Google search crawlers is a warning; blocking training-only crawlers is noted as info), a sitemap,
  llms.txt and its format, and per page meta robots `noindex`/`nosnippet`, invalid or missing JSON-LD, and a
  missing `<html lang>`. They are reported in `discoverability` and `pages[].signals` and never change the card
  score. `--no-discovery` turns them off.
- **`--brief`**: compact JSON for AI agents with, per page, the file, the score, each issue with a fix hint, and
  fixes with snippets.
- **`--json` now includes fixes**: `pages[].fixes` and a top-level `actions` list that groups the same fix across
  pages, ordered by score gain.
- **A fix hint on every warning** (`hint`), from a catalogue of all warning codes. The catalogue is in
  [docs/warning-codes.md](docs/warning-codes.md) and exported as `CODES`.
- **`coverage`** on pages and the summary: how much of the 100 points could be checked. The terminal says "70% of
  checks ran" when image checks were skipped.
- Partial credit for `twitter:card="summary"` when the image is big enough for `summary_large_image`.
- Docs for agents shipped in the package: [llms.txt](llms.txt), an agent skill
  ([skills/shipcard/SKILL.md](skills/shipcard/SKILL.md)) and [docs/json-output.md](docs/json-output.md).
  [AGENTS.md](AGENTS.md) for contributors.
- Library exports: `toJsonReport`, `toBriefReport`, `parseRobotsTxt`, `isAllowed`, `checkSite`,
  `checkPageSignals`, `discoverSite`, `llmsTxtProblems`, `CODES`, `issue`, `CRAWLERS`.

### Changed

- `production-urls` is skipped on pages with no `og:url`, canonical or image URLs. Their missing tags already cost
  points, so it no longer counts against them twice.
- Fix weights are score points. When checks are skipped they are scaled up, so "48 → 100, +52" adds up.
- Fix snippets use bracketed placeholders such as `[Page title, 10-70 characters]` instead of plausible text, and
  the content check fails a page that publishes one.
- The package ships readable `.js` and `.d.ts` files per module instead of two minified bundles.
- Updated htmlparser2 to 12, image-size to 2.3, TypeScript to 7 and vitest to 5.1.2. tsup was removed.

### Fixed

- Piped output (`shipcard --json | jq`) was cut off at 64 KB because the CLI exited before stdout flushed.
- CI had been failing since 0.3.0 (Node 18 couldn't run the tests), and the CLI tests silently skipped in CI
  because they ran before the build.
- Folder and sitemap audits parsed every page twice; a 400-page audit is about 12% faster.

## 0.4.0 - 2026-11-22

- Reweighted scoring. Checks that cannot run (`--no-images`, remote images under `--offline`) are skipped instead
  of failed, and fallback tags earn partial credit.
- `--fail-on <warn|fail>` to fail CI on any page with that status.
- Multi-page reports include `minScore`, the worst page's score.
- Fixed an audit error that could stop a folder scan.

## 0.3.0 - 2026-11-22

- Audit a live site from its XML sitemap, including sitemap indexes, with `--max-pages`.
- `--ignore` glob patterns, and redirect stubs skipped by default (`--include-redirects` to keep them).
- New checks: image aspect ratio, AVIF images, social tags placed late in the HTML, duplicate core tags, and the
  same title or description on several pages.
- GitHub Actions CI.

## 0.2.1 - 2026-11-22

- Replaced cheerio and picocolors with htmlparser2 and small built-in ANSI helpers.

## 0.2.0 - 2026-11-22

- Cleanup, bug fixes and dependency updates.

## 0.1.2 - 2026-08-12

- Detect split client/server build output folders automatically.
- Hints when declared image dimensions don't match the file, and when an image exists in another folder.

## 0.1.1 - 2026-08-12

- `--offline` mode and local-first image resolution: production image URLs are mapped onto the build folder.
- Fix suggestions with snippets; lighter dependencies.

## 0.1.0 - 2026-06-05

- First release: audit Open Graph and Twitter card tags in a folder, file or URL, score each page, and preview
  cards for each platform. Published as `@otterolie/shipcard` from 0.1.0 on.
