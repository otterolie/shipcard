# Roadmap

What shipcard is working towards, in the order it makes sense to build it. Each version has a theme, and each item
says what "done" means so it can be picked up and finished. Plans change; [CHANGELOG.md](CHANGELOG.md) records
what actually shipped.

## What shipcard is for

shipcard answers one question before a site goes live: **when someone shares a link to this site, or an AI
assistant cites it, will it look right?** That covers the social card and whether search engines and AI tools can
read the page at all.

These hold for every release:

- **Built output first.** It reads the HTML that will be deployed, not the source, so it works with any framework.
  A browser is optional, never required.
- **Every problem has a fix.** A warning without a concrete next step doesn't ship.
- **Made for agents as much as people.** Stable codes, compact `--brief` JSON, built-in MCP tools, exit codes that
  mean one thing, and docs that ship with the package.
- **Small.** Two runtime dependencies today (`htmlparser2` and `image-size`). A new one has to remove more work than
  it adds.
- **Stable contract.** Codes and JSON fields are only renamed with a deprecation period. Scoring changes are listed
  under "Breaking" in the changelog.

## 0.5: agent-ready output and discoverability

Done in 0.5.0: `--brief`, fixes and actions in JSON, a fix hint for every code, the code catalogue, robots.txt,
sitemap, llms.txt, meta robots and JSON-LD checks, scoring v2 with coverage, Node 22, and a codebase arranged so
checks, codes, platforms and crawlers are each added in one place.

## 0.6 (current): MCP, source-file hints and setup

Done in 0.6.0 and 0.6.1:

- Built-in stdio MCP server (`shipcard mcp`) with `audit_site`, `audit_url`, `check_image`, `explain_code`, and
  `compare_reports`, published to the Official MCP Registry (`io.github.otterolie/shipcard`).
- `shipcard init` to wire `.mcp.json`, `.agents/skills/shipcard/SKILL.md`, and an optional `AGENTS.md` note into a
  repo, plus `.claude-plugin/plugin.json` for Claude Code.
- Framework detection and source-file mapping for Next.js (App and Pages Router, including dynamic `[slug]` routes),
  Astro, Vite, Nuxt, SvelteKit, Remix/React Router, Hugo, and Eleventy.
- `--site-url` for auditing local dev servers (`http://localhost:3000`), static SPA shell detection
  (`spa-client-only-shell`), placeholder URL guard (`placeholder-url`), `shipcard check-image`, `shipcard explain`,
  `--compare`, default `.` target, `schemaVersion`, `imageSpec`, and grouped actions with `--failures-only` in JSON.
- Project-root scanning fixed so `discoverSite` reads `dist/robots.txt`, `sitemap.xml` and `llms.txt` cleanly,
  LinkedIn `largeH: 627`, bounded HTML fetches, expanded crawler list, and discoverability in `--preview`.

## 0.7: config, baselines, safe fixes and CI gates

Theme: drop shipcard into any team repo and CI pipeline in under five minutes, fail only on new problems, and lock
down the JSON contract with real schemas and evals.

### Goals for 0.7

1. A team can add shipcard to CI in under five minutes and fail only on new problems, never legacy pages.
2. Every warning code is triggered by a real fixture test, and the JSON output is validated against published schemas.
3. An offline audit of 1,000 pages finishes in under a second on a laptop, with zero new runtime dependencies.

### Work items

**1. Published JSON schemas and full code coverage**
- `schema/report.schema.json` and `schema/brief.schema.json` shipped in the package and validated in tests against
  real fixture output.
- A fixture test that triggers every warning code in `CODES` at least once, plus terminal output snapshots.
- Done when: changing a report field or adding a code without updating schemas or fixtures fails `npm test`.

**2. Config file**
- `shipcard.config.json` (and `"shipcard"` in `package.json`): target, `siteUrl`, ignore patterns, gates (`failOn`,
  `failBelow`), thresholds from `limits.ts`, platforms to skip, discovery on/off, and per-path overrides (for example
  no `jsonld-missing` under `/legal/**`).
- Published JSON Schema for editor autocomplete, plus `--print-config` to inspect the merged settings.
- Done when: every CLI flag can be set in config, CLI flags override config, and an invalid config exits 2 naming the
  bad key.

**3. Baselines: fail only on new problems**
- `--baseline shipcard-baseline.json` compares against a saved report and exits 1 only on new issues or score drops.
- `--update-baseline` writes the current state. Issues match by page path and code so unrelated edits stay quiet.
- Done when: adding one broken page to a repo with existing warnings fails CI, while fixing an old issue prints
  progress.

**4. `shipcard fix`: safe fixes for static HTML**
- `shipcard fix ./dist` splices safe tag fixes into static HTML files via `applyFixes`. `--dry-run` prints a unified
  diff.
- Never writes bracketed placeholders: fixes needing real copy are skipped and listed as "needs your copy". Writes
  only inside the target folder and refuses to overwrite a file changed since the audit.
- Done when: running `fix` then `audit` on static fixtures clears all fixable issues, and `--dry-run` touches nothing.

**5. CI formats and GitHub Action**
- `--format sarif` for GitHub code scanning and `--format github` for `::error file=...` annotations.
- A GitHub Action (`otterolie/shipcard-action`) that runs the audit, uploads SARIF, and keeps one updating PR summary
  comment instead of spamming new ones.
- Done when: a sample PR shows inline annotations and a single updated comment.

**6. Agent eval harness (`evals/`)**
- Broken fixture repos (Next.js App Router, Astro, Vite SPA, plain HTML, blocked `robots.txt`) that test coding
  agents end to end: turns to pass, zero shipped placeholders, and leaving intentional `robots.txt`/`noindex` blocks
  alone until confirmed.
- Done when: the eval suite runs reproducibly and gates changes to `--brief`, `SKILL.md`, and MCP tool descriptions.

**7. Speed and robustness**
- HTTP `Range` requests for remote images (reading only the header, falling back to a capped download).
- `--concurrency <n>` for pages and image fetches, plus `npm run bench` on a generated 1,000-page site in CI.
- Done when: 1,000 offline pages audit in under 1 second and remote image probes avoid downloading full multi-MB files.

## 0.8: deep AI discoverability and live bot checks

Theme: make shipcard the single check for whether a site is both share-ready and ready for search and AI citations.

- **Discoverability 1.1**: test every audited page against `robots.txt` (not just `/`), read `X-Robots-Tag` headers on
  URL audits, diff scanned pages against `sitemap.xml` (missing pages, 404s, redirects), check canonical-vs-sitemap
  alignment, and validate basic `hreflang` links.
- **Live bot User-Agent simulation (`--as <bot>`)**: fetch live URLs as `Twitterbot`, `facebookexternalhit`,
  `LinkedInBot`, `Slackbot-LinkExpanding`, or `OAI-SearchBot` to catch WAF/Cloudflare blocks or bot-specific HTML
  differences.
- **JSON-LD by type**: required and recommended properties for `Organization`, `WebSite`, `Article`/`BlogPosting`,
  `Product`/`Offer`, `LocalBusiness`, `BreadcrumbList`, and `FAQPage`.
- **AI answer previews and `llms.txt` tools**: favicon (`>=48x48`), `og:site_name`, and `apple-touch-icon` checks
  shown next to social cards in `--preview`; `llms.txt` link verification and `shipcard llms init`; optional checks
  for `llms-full.txt` and `Accept: text/markdown`.
- **Platform cache helpers**: direct links to refresh changed URLs in Facebook Sharing Debugger and LinkedIn Post
  Inspector.
- Done when: every new check has a warning code, a fix hint, a fixture test, and MCP/CLI support.

## 0.9: browser rendering and build plugins

Theme: catch client-only JavaScript tags that real crawlers miss, and plug straight into build pipelines.

- **Optional Playwright peer dependency**: render pages in a headless browser only when requested, and report tags
  that appear only after JavaScript runs (since social crawlers do not execute JS, those cards fail in the wild).
- **Real card screenshots** in `--preview`.
- **Build plugins** for Vite, Astro, and Next.js that run the audit after build and enforce gates automatically.
- **Streaming watch mode for agents**: `--watch --brief` prints one compact JSON line per rebuild.
- Done when: a JS-only SPA fixture flags client-only tags under `--render`, and the core install still needs no
  browser.

## 1.0: stable

Theme: freeze the contract so teams, CI pipelines, and agents can depend on shipcard long-term.

- `schemaVersion`, JSON schemas, warning codes, exit codes, MCP tool signatures, and config format are frozen with a
  documented deprecation policy.
- Small static docs site generated from the README, warning code catalogue, and JSON schemas (audited by shipcard
  itself on every deploy).
- Strict semver from 1.0 on: scoring changes happen only in major versions or behind an explicit config option.

## Ideas, not yet planned

- Batch mode across several sites with one summary (agencies, monorepos).
- Per-page score history across runs.
- Checks for `<link rel="me">`, Mastodon `fediverse:creator`, and Bluesky-specific tags.
- A "share test" page listing a site's URLs with one-click links to each platform's debugger.

Suggestions are welcome as GitHub issues. Say which version theme they fit, or why they need a new one.
