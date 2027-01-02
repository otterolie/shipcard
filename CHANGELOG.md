# Changelog

All notable changes to shipcard. Versions follow [semver](https://semver.org); while shipcard is below 1.0, a
minor version can change scores, output fields or flags, and those changes are listed under "Breaking".

## 0.17.1 - 2027-01-02

Repairs 0.17.0, which broke `og-image` for everyone who runs shipcard with `npx`.

- Fixed `npx @otterolie/shipcard og-image` and the `generate_og_image` MCP tool, which stopped with "PNG rendering requires optional dependency". `@resvg/resvg-js` is installed with shipcard again.
- Fixed `shipcard shrink` through `npx`: it now finds `sharp` in your project, and the message shows a command that works.
- Fixed Next.js audits that failed healthy builds. Next.js's own `404`, `500`, `_global-error` and `_not-found` pages are left out, in `shipcard .` as well as in `@otterolie/shipcard/next`.
- Next.js audits also read `app/robots.ts` and `app/sitemap.ts`, ignore an `./out` folder from before the last build, and say so when there are no prerendered pages to check.
- Fixed `--watch` with `--write`, which ran again and again when the file was inside the watched folder.
- Fixed installs next to `sharp` older than 0.33. `sharp` is no longer a peer dependency.
- `shipcard shrink` no longer writes a JPEG into a `.png` file, picks WebP when `--output` ends in `.webp`, and exits `1` when the image is still over the limit.
- `shipcard init --all` and `--ci` check the project folder in Next.js projects, because `./out` only exists with `output: "export"`.
- A failed Astro, Vite or Next.js gate no longer prints the whole report after the error.
- **Breaking:** needs Node 22 or newer again. 0.17.0 said Node 20, but `image-size` needs 22, so Yarn and strict npm installs failed there. Node 20 has had no security fixes since April 2026.

## 0.17.0 - 2027-01-02

- Faster cold `npx @otterolie/shipcard`: moved `@resvg/resvg-js` out of `optionalDependencies` into optional `peerDependencies` so auditing no longer downloads a native binary (install `@resvg/resvg-js` when generating PNGs with `shipcard og-image`, or pass `--format svg`).
- Lowered minimum Node.js version from `>=22` to `>=20` and marked the package `"sideEffects": false`.
- Added repeatable `--write <format>:<file>` so CI can emit multiple formats (Markdown, JSON, SARIF, GitHub annotations) in a single audit pass.
- Added `@otterolie/shipcard/next` (`auditNextBuild()`) for Next.js App Router, Pages Router, and static exports (works with Turbopack and Webpack).
- Added `shipcard shrink <image>` and `shrinkImage()` (using optional peer `sharp`) to resize and compress oversized `og:image` files under WhatsApp's 600 KB limit.
- `shipcard init --all` now also scaffolds `shipcard.config.json` and `.github/workflows/shipcard.yml` alongside MCP, the agent skill, and `AGENTS.md`.
- Added a subtle attribution footer to `renderPrComment()` (`--format markdown`).
- Release workflow now also verifies `gemini-extension.json#version`.

## 0.16.2 - 2027-01-01

- `renderPrComment()` (`--format markdown`) now includes Gold status and what is left to fix for it.
- `--preview` HTML and terminal reports now render Gold with a distinct gold badge and accent.
- Multi-page Gold checks ignore `noindex` (`notScored`) pages so an intentional thank-you or 404 page no longer blocks Gold.
- Exported the `Gold` TypeScript type from the package root, and synced `docs/json-output.md`, `docs/reference.md`, `llms.txt`, and `ROADMAP.md`.

## 0.16.1 - 2027-01-01

- The MCP server now tells agents what Gold takes, and `explain_code` answers `gold`. An agent asked to "go for Gold" had
  to read shipcard's source to find out.

## 0.16.0 - 2027-01-01

- New level above 100: **Gold**. It takes a score of 100 on every page, plus image alt text, a correct declared image
  size, structured data, a sitemap, and a `robots.txt` that lets search and AI crawlers in. Scores do not change. The
  report says what is left to fix, and `--json` has it in `summary.gold`. In code: `goldStatus()`, `goldGaps()` and
  `GOLD_CODES`.

## 0.15.0 - 2027-01-01

### Breaking

Two scores were unfair, found by checking 108 launch pages:

- An `og:image` over 600 KB now costs 5 points, with a fix to compress it. WhatsApp often drops such images, yet the page
  could score 100.
- An image slightly under 1200x630 no longer loses all 10 size points. 1200x600, the size of GitHub's own cards, loses 2.
  Images of at least 600x315 lose 5, and smaller ones still lose 10.

## 0.14.0 - 2027-01-01

- Pass several page URLs of one site, `shipcard <url> <url> ...`, to get one report with one summary. In code, `audit()`
  takes an array and `auditUrls()` is exported. The report's `target.type` is then `"urls"`.
- New info note `platform-title-truncated` on each platform that cuts the title off. WhatsApp and iMessage do so from
  about 60 characters. It does not change the score.

### Breaking

- `meta.raw.links` in `--json` no longer lists stylesheets, preloads and other loading hints. They took up to 23 KB for
  one page. Canonical, icon, alternate and other links are still there.

## 0.13.4 - 2027-01-01

- Added an icon to the MCP Registry listing.

## 0.13.3 - 2027-01-01

- In a Next.js project, an unrelated HTML file (such as a Google verification file in `public/`) no longer hides the
  prerendered pages from the report. Static exports, and folders you pass yourself such as `./public`, work as before.

## 0.13.2 - 2026-12-29

- shipcard can be installed as a Gemini CLI extension.
- A hosted MCP server at `https://shipcard.blendlines.com/mcp` checks public links without an install. It cannot see your files.

## 0.13.1 - 2026-12-28

- Vite, Next.js, Astro, Nuxt, SvelteKit and Eleventy projects without a config file are now recognised from `package.json`, so
  fixes name the source files to edit instead of only the built HTML.
- Rewritten agent skill: it covers checking a live link, says to read the report file, and is shorter.
- The relative `og:image` message no longer repeats its own fix.
- Added an icon for the Claude Code plugin.

## 0.13.0 - 2026-12-28

- Some sites, such as TikTok, send card tags only to link checkers they know. When a live page has no card tags, shipcard now
  asks once more as WhatsApp. If that finds tags, the report uses them and adds the new warning `tags-only-for-some-apps`,
  because apps the site does not recognise still show no card. It does not do this with `--as`.
- Plainer wording in the docs site, help and fixes. The summary now says a link "looks good when shared", not "looks great".

## 0.12.2 - 2026-12-28

- Shorter README. The full list of checks, flags, config options and library functions is now in `docs/reference.md`.
- An image file that shipcard may not read is reported as a permission problem instead of a missing file.

## 0.12.1 - 2026-12-28

- When a site sends more response headers than Node accepts (16 KB by default; some American Express pages send 33 KB), the
  error now says how to raise the limit instead of only `UND_ERR_HEADERS_OVERFLOW`.

## 0.12.0 - 2026-12-28

### Breaking

- An `og:image` over 5 MB now loses the 15 "image loads" points, because many platforms refuse files that large. It used
  to get a warning and could still score 100. A page with no other problems now scores 85, so a `--fail-below` gate above
  that will fail.
- When auditing a live URL or sitemap, an `og:image` on a host that does not exist (often two URLs joined by mistake, as in
  `https://acme.comhttps://cdn.acme.com/og.png`) now fails as `og-image-not-found`. It used to count as "not checked" and
  could still score 100. Timeouts and temporary DNS failures still count as not checked, and so does any DNS failure when
  auditing a folder, since your computer may be offline.

## 0.11.0 - 2026-12-28

### Breaking

- Terminal output says `Link preview: 98/100` instead of `Score: 98/100`. Scripts should read `summary.score` from
  `--json` or `--brief`, which has not changed. No score changes in this release.

### Added

- A search and AI verdict beside the score: `Open`, `Partly blocked`, `Blocked` or `Unknown`, with the reason ("robots.txt
  blocks ChatGPT, Claude and Perplexity from this page"). A page can score 100 and still be closed to AI search, and the
  score alone did not say so. It is `summary.searchAccess` in JSON, and also covers `noindex` and `nosnippet`.
- `summary.verdict`: one plain sentence covering both answers, at the top of terminal output and PR comments.
- `CRAWLERS` entries have a `product` name, such as "ChatGPT" for `OAI-SearchBot`.

### Fixed

- A robots.txt that times out or returns a server error is reported as unreadable instead of missing, and its crawlers
  are no longer reported as allowed.

## 0.10.3 - 2026-12-28

- Folder audits and `shipcard fix` no longer treat a saved `--preview` report as one of your pages. Running
  `shipcard . --preview` twice lowered the score, and in projects with `.next`, `public/` or `client/` output it could
  audit the wrong folder or only the report itself. Reports are recognised by a marker, so any filename works. A report
  saved by an older version is still counted until it is overwritten or deleted.

## 0.10.2 - 2026-12-28

- GitHub Action: [`otterolie/shipcard-action`](https://github.com/otterolie/shipcard-action) keeps one updating pull
  request comment, annotates source files and links the card previews. `shipcard init --ci` now sets it up.
- Fixed file paths in `--format github` and `--format sarif` for sites in a subfolder. They are now relative to the
  repository (`apps/web/src/pages/index.astro`), so GitHub shows them on the right file.

## 0.10.1 - 2026-12-27

- 1200px-wide images must be at least 627px tall to pass the size check, up from 600 in 0.10.0. LinkedIn shows shorter
  images as a small thumbnail, so pages using 1200x600 images score lower again. 1200x628 still passes.
- Restyled the `--preview` report: a green header with the overall score, cards that look closer to each app, and fixes
  listed by the points they add. It is still one offline HTML file.
- New README screenshot and social image. `npm run media` regenerates both from a real audit (needs Chrome).

## 0.10.0 - 2026-12-27

### Breaking

- 1200px-wide images from 600px tall now pass the size check, so pages using common 1200x628 or 1200x600 cards score
  higher. 1200x630 is still the recommended size.
- MCP tools reject unknown, missing or wrongly typed arguments instead of ignoring them.
- New warnings (below) count as new issues against an existing `--baseline`. Re-run with `--update-baseline` after
  upgrading, or suppress a code per path under `overrides`.

### Added

- Folder audits compare `sitemap.xml` and `llms.txt` with the build: `sitemap-url-not-found`, `sitemap-url-noindex`,
  `sitemap-url-not-canonical`, `sitemap-pages-missing` (info) and `llms-txt-broken-link`. Sitemap indexes and subpath
  sites work. Dead-link checks are skipped where a build folder can't prove a route is missing (SSR output, SPA
  fallbacks, `_worker.js`, 200 rewrites). Sitemap URL audits report the noindex and canonical conflicts.
- `jsonld-missing-fields`: properties Google requires for `Product` (and its offers), `LocalBusiness`,
  `BreadcrumbList`, and `WebSite` on the home page.
- Facebook Sharing Debugger and LinkedIn Post Inspector links in terminal output for live URLs, `--preview` pages and
  PR comments, plus `refreshLinks()` and `publicPageUrl()` in the library.

- MCP audit results list the worst pages first and cut long lists (15 findings, 8 paths per finding), naming what was
  cut in `truncated`. A 1,000-page audit used to return about 3.5 MB.

### Fixed

- A published site folder with a page at `/build/`, `/dist/` or similar was mistaken for a project, so only that one
  page was audited. A folder with `index.html` beside `robots.txt` or `sitemap.xml` is now audited whole, unless the
  subfolder is a full site itself. `.venv` folders are skipped.
- `llms-txt-invalid` no longer asks for a `>` summary, which llmstxt.org lists as optional.
- The Fixes panel in `--preview` no longer overflows on phones.

### Security

- Updated `domutils` (via `htmlparser2`) in the lockfile to clear six denial-of-service advisories. shipcard only uses
  the streaming parser, not the affected functions.

## 0.9.0 - 2026-12-20

### Security

- Hardened local image path containment (`isInsideDir` now checks realpaths to block symlink escapes, `resolveReference` blocks path traversal, stdin local file reads, and non-`http(s):` absolute schemes).
- Hardened `--preview --embed` so unverified local paths under `--no-images` are never read and non-`http(s):` / non-image `data:` URLs (e.g. `javascript:`, `file://`) are rejected.
- Sanitized Markdown links, `<summary>` HTML, and code spans in `renderPrComment`; rejected CR/LF/NUL characters in `--as` User-Agent overrides; guarded `lookupCode()` with `Object.hasOwn()` to prevent prototype property leaks.
- Eliminated ReDoS vectors in `robots.txt` wildcard matching (linear-time two-pointer matcher), `llmsTxtProblems()`, and glob compilation; capped `originReader` fetches at 512 KiB and local image reads at `MAX_IMAGE_FETCH_BYTES` before reading into memory.

### Fixed

- **Extraction & scoring:** Restricted meta-robots `noindex` detection to `robots` + search crawlers (so `<meta name="GPTBot" content="noindex">` no longer marks pages `notScored`), supported dual `name`+`property` `<meta>` tags, ignored `<template>` and `<noscript>` refreshes, parsed `application/ld+json; charset=utf-8`, supported `twitter:image:src`, collapsed multi-line whitespace, fixed bracketed title false positives, fixed IPv6 `[::1]` localhost/placeholder detection, and prevented surrogate-pair splits in emoji truncation.
- **Image validation & previews:** Applied EXIF orientation swaps (`5–8`), case-insensitive `Content-Type` normalization, strict web-card format checks, safe HTTP 206 `Content-Range` retry when total length is `*` or offset is non-zero, User-Agent-scoped image caching (never caching transient network errors), accurate `assessImage()` local file checks, and suppressed false platform size warnings when images are unchecked (`--no-images` / `--offline`).
- **Discovery, auditors, frameworks & generators:** Fixed `parseXRobotsTag` HTTP-date commas (`unavailable_after`), `robots-blocks-all` precision (`Disallow: /$` / `Allow:`), Vite/SvelteKit/Hugo/Eleventy root folder scanning (`_site` added), Vite + `react-router` framework misclassification, Next.js `src/app/` target files, `<image:loc>` sitemap exclusion and redirect deduplication, `overrides` matching on URL/sitemap audits, `compareReports` `siteWarnings` diffing & validation, `applyFixes` unclosed `<title>` / omitted `</head>` safety, and subpath preservation + custom font loading in `og-image` and `llms init`.
- **CLI, watch, MCP & plugins:** Added `--no-offline` and `--no-config` flags, auto-created parent directories for `--output`/`--preview`/`--update-baseline`, fixed `--watch` single-file and `--update-baseline` loops, omitted `npm ci` in Hugo CI workflows, added MCP `2025-11-25` protocol negotiation and JSON-RPC notification silence, skipped Vite library/failed/non-HTML and Astro pure-SSR builds, and placed `"types"` first in `package.json` `"exports"`.

## 0.8.1 - 2026-12-20

### Changed

- Linked the live web scanner ([shipcard.blendlines.com](https://shipcard.blendlines.com/)) prominently from `README.md`, `llms.txt`, and the static docs site.

## 0.8.0 - 2026-12-20

### Added

- `shipcard og-image [target]` (and MCP tool `generate_og_image`): generates a crisp 1200x630 PNG (under 600 KB,
  WhatsApp/LinkedIn/X/Meta safe) or SVG Open Graph card directly into the detected framework's static folder
  (`public/og.png`, `static/og.png`, or Next.js App Router `app/opengraph-image.png`), supporting `--theme dark|light|gradient`,
  `--accent`, `--logo`, `--font`, and `--eyebrow`, powered by optional dependency `@resvg/resvg-js`.
- `shipcard llms init [target]` (and MCP tool `generate_llms_txt`): scans a built site folder or sitemap URL and
  generates a valid `/llms.txt` grouped into Markdown sections that passes shipcard's own `llms.txt` check.
- Zero-dependency build plugins exported as `@otterolie/shipcard/astro` (hooks `astro:build:done`, inherits `config.site`)
  and `@otterolie/shipcard/vite` (hooks `closeBundle`, skips SSR passes); both auto-load `shipcard.config.json`, write
  optional HTML previews, and fail the build when a configured gate (`failOn`, `failBelow`, `baseline`) fails.
- Live bot User-Agent simulation (`--as <bot>`, config `as`, and MCP `audit_url` `as` parameter) supporting `linkedin`,
  `facebook`/`meta`, `x`/`twitter`, `slack`, `discord`, `whatsapp`, `telegram`, `bluesky`, `google`, `bing`, `openai`,
  `claude`, `perplexity`, or custom User-Agent strings, with WAF/bot-block hints on HTTP 401/403/429 responses.
- Per-page `robots.txt` path checking (`robots-blocks-page`) so disallowed subpaths (like `/docs/`) are flagged on the
  affected pages while respecting `noindex` and config `overrides`.
- HTTP `X-Robots-Tag` response header parsing (`x-robots-tag-noindex`, `x-robots-tag-nosnippet`) on URL and sitemap
  audits, treating header-level `noindex`/`none` identically to `<meta name="robots">`.
- Automatic detection of prerendered Next.js HTML under `.next/server/app` and `.next/server/pages`, pairing them with
  `public/` for local image and discoverability resolution without requiring `output: "export"`.

### Fixed

- `shipcard init --config` now writes the hosted `$schema` URL (`https://otterolie.github.io/shipcard/schema/config.schema.json`)
  so editor autocomplete works immediately for `npx`-only users without installing `@otterolie/shipcard` locally.

## 0.7.3 - 2026-12-14

### Changed

- Rewrote `README.md` for npmjs.com (compact layout, narrow code blocks without horizontal scroll, npm badges, and all
  absolute links/images) and tightened the `package.json` description.

## 0.7.2 - 2026-12-14

### Fixed

- Use absolute URLs for the preview screenshot and doc links in `README.md` so the npm package page renders every
  image and link cleanly without shipping PNGs inside the tarball.
- Increase the npm propagation wait in `.github/workflows/release.yml` so Official MCP Registry and GitHub Release
  publishing don't time out during slow registry replication.

## 0.7.1 - 2026-12-14

### Added

- MCP `audit_site` now auto-loads `shipcard.config.json` or `package.json#shipcard` from the project folder (honoring
  `ignore`, `siteUrl`, `platforms`, `overrides`, `maxPages`, `concurrency`, `offline`, and `discovery` with explicit
  tool arguments taking precedence), and `audit_url` accepts `baselinePath`.
- `shipcard init --config` and `shipcard init --ci` to scaffold a starter `shipcard.config.json` (pre-filled with the
  detected framework's build folder and inferred `siteUrl`) and `.github/workflows/shipcard.yml`.
- `--verbose` flag for terminal output; by default, 5 or more pages sharing a directory prefix, status, and issue
  codes collapse into one summary row (for example `/compare/* (120 pages)`).
- Static docs site (`https://otterolie.github.io/shipcard/`) generated via `npm run build:site` with one page per
  warning code, hosted JSON schemas, `/llms.txt`, and a GitHub Pages deploy workflow audited by shipcard itself.
- Local image resolution now strips subpath prefixes from `--site-url` (for example GitHub Pages project sites at
  `https://user.github.io/repo/og.png` map to `./dist/og.png` offline).
- CI runs `BENCH_MAX_MS=1000 npm run bench:only` on every push and PR.

### Fixed

- `--format github` and `--format markdown` no longer print ANSI gate-failure lines to stdout when `--fail-on` or
  `--fail-below` triggers, and `--format sarif` now returns JSON errors on failure.
- `--print-config` now validates CLI flags instead of silently printing `null` for bad numeric values.
- `toBriefReport` now includes `imageSpec` when `whatsapp-image-too-large` is the only image warning.
- `--preview` now renders the Discoverability section with a neutral panel when all checks pass instead of a yellow
  warning box.
- `<meta name="...">` robots parsing now covers every crawler in `CRAWLERS`, `NO_COLOR=""` follows `no-color.org`,
  `unifiedDiff` returns `""` for identical inputs, and the MCP stdio loop rejects malformed JSON-RPC payloads cleanly.

### Changed

- Split the CLI into focused modules (`src/cli/args.ts`, `commands.ts`, `io.ts`, `run.ts`, `watch.ts`, `main.ts`) and
  moved `audit()` to `src/audit/index.ts` so `src/index.ts` is a clean re-export barrel with no circular imports.
- Enabled `verbatimModuleSyntax` and `noUnusedParameters` in `tsconfig.json`, synced `warningCode` values into
  `schema/config.schema.json`, added `scripts/sync-version.mjs` to the `npm version` hook, and verified every manifest
  and changelog section in `.github/workflows/release.yml` before publishing.

## 0.7.0 - 2026-12-14

### Added

- Config files: put flags in `shipcard.config.json` or a `"shipcard"` block in `package.json` (`target`, `siteUrl`,
  `ignore`, `failOn`, `failBelow`, `timeout`, `maxPages`, `concurrency`, `offline`, `images`, `discovery`,
  `includeRedirects`, `failuresOnly`, `format`, `baseline`, `platforms.skip`, `platforms.require`, and per-path
  `overrides`). CLI flags override config, unknown or invalid keys exit 2 naming the bad key, and `--print-config`
  prints the merged settings.
- `shipcard fix [target] [--dry-run] [--json]` to splice safe tag fixes straight into static HTML files. Fixes that
  need real copy or a real domain are skipped and listed as "needs your copy", files outside the target folder are
  never touched, files modified on disk during the run are not overwritten, and `--dry-run` prints a unified diff.
- Published JSON schemas (`schema/report.schema.json`, `schema/brief.schema.json`, `schema/config.schema.json`) and a
  fixture test that triggers every warning code in `CODES`.
- Framework-specific `og:image` creation steps on missing-image fixes (`app/opengraph-image.tsx` or `.png` for Next.js
  App Router, `nuxt-og-image` for Nuxt, `Astro.site` + `public/og.png` for Astro, `images` front matter for Hugo,
  `static/og.png` for SvelteKit, and `public/og.png` for Vite/Remix). Shown in terminal, `--json`, and `--brief`.
- Baselines with `--baseline <file>` and `--update-baseline` (and `baselinePath` on MCP `audit_site`). Fails with exit
  code 1 only on new issues or score drops, matching issues by page path and code so old warnings stay quiet while
  fixes show progress.
- CI output formats via `--format sarif` (SARIF 2.1.0), `--format github` (`::error` / `::warning` annotations mapped
  to detected source files), and `--format markdown` (PR comment summary with a `<!-- shipcard-report -->` marker and
  public `og:image` preview).
- `--concurrency <n>` for parallel folder and sitemap audits, plus `npm run bench` (1,000 offline pages in ~160 ms).
- `.claude-plugin/marketplace.json` so Claude Code can install shipcard directly from the repo.

### Changed

- Remote image checks now send an HTTP `Range: bytes=0-65535` probe first and read dimensions and total byte size from
  the header when the server supports partial content, falling back to a capped full download only when needed.
- `--output <file>` now writes the full report to disk and prints only a one-line summary to stdout (compact JSON when
  `--json` or `--brief` is set) instead of dumping megabytes to stdout.
- `compareReports` now counts platform-level warnings the same way whether comparing full reports or `--brief` reports.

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
