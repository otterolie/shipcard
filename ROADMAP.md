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
- **Built for agents as first-class users.** Native MCP tools, discoverable skills/plugins, token-safe `--brief`
  JSON, exact source-file hints, exit codes that mean one thing, and docs that ship with the package.
- **Small.** Minimal runtime dependencies (`htmlparser2` and `image-size` today). A new one has to remove more work
  than it adds.
- **Stable contract.** Codes and JSON fields are only renamed with a deprecation period. Scoring changes are listed
  under "Breaking" in the changelog.

## 0.5: agent-ready output and discoverability

Done in 0.5.0: `--brief`, fixes and actions in JSON, a fix hint for every code, the code catalogue, the robots.txt,
sitemap, llms.txt, meta robots and JSON-LD checks, scoring v2 with coverage, Node 22, and a codebase arranged so
checks, codes, platforms and crawlers are each added in one place.

## 0.6 (this release): agent distribution, MCP and zero-friction first run

Done in 0.6.0:

- **Built-in MCP server (`shipcard mcp`)**: zero-dependency stdio JSON-RPC 2.0 server with `audit_site`,
  `audit_url`, `check_image`, `explain_code`, and `compare_reports`.
- **Agent ecosystem packaging & `shipcard init`**: idempotent `.mcp.json`, `.agents/skills/shipcard/SKILL.md`, and
  optional `AGENTS.md` setup, plus `.claude-plugin/plugin.json` for Claude Code plugins.
- **Framework detection & exact source-file mapping**: detects Next.js (App & Pages Router, including dynamic
  routes), Astro, Vite, Nuxt, SvelteKit, Remix/React Router, Hugo, and Eleventy, returning `framework` and resolved
  `sourceFiles` in `--brief` and `--json`.
- **Dev-server audits, SPA detection & agent CLI tools**: `--site-url`, static `spa-client-only-shell` detection,
  `placeholder-url` guard with bracketed `[your-domain.com]` fallback, `shipcard check-image`, `shipcard explain`,
  `--compare`, default `.` target, `schemaVersion: "1"`, `imageSpec`, and token-safe action grouping +
  `--failures-only` in `--brief`.
- **Core reliability fixes**: project-root scanning normalized to build root (fixing `discoverSite` and canonical
  snippets), LinkedIn `largeH: 627`, bounded HTML downloads, redirected origin + `--offline` discovery, expanded
  search/AI crawlers, and discoverability in `--preview`.

### Remaining for 0.6.x

**1. Published JSON schemas & full code coverage**
- `schema/report.schema.json` and `schema/brief.schema.json`, validated in tests against real output.
- A test fixture that triggers every warning code in `CODES` at least once, plus terminal output snapshot tests.

**2. Agent benchmark / eval harness (`evals/`)**
- Broken fixture repos (Next.js App Router, Astro, Vite SPA, plain HTML, blocked `robots.txt`) with an eval harness
  measuring turns-to-pass, tokens consumed, zero shipped placeholders, and safe handling of intentional `noindex` /
  `robots.txt` blocks.

**3. MCP Registry listings**
- Publish `@otterolie/shipcard` (`npx -y @otterolie/shipcard mcp`) to the Official MCP Registry, Smithery, and Glama.

## 0.7: config, baselines, safe fixes and CI gates

Theme: drop shipcard into any team repo and CI pipeline in under five minutes, failing only on new problems.

- **Config file**: `shipcard.config.json` (and `"shipcard"` in `package.json`) with published JSON Schema,
  `--print-config`, thresholds, ignored platforms, and per-path overrides (e.g. no `jsonld-missing` on `/legal/**`).
- **Baselines**: `--baseline shipcard-baseline.json` and `--update-baseline` to fail CI only on new issues or score
  drops, matched by page path and code.
- **`shipcard fix`**: apply safe tag fixes to static HTML files (plus `robots.txt` / `llms.txt` scaffolding) with
  `--dry-run` unified diffs; never writes bracketed placeholders, writes only inside the target folder, and refuses
  to run if a file changed since the audit.
- **CI integrations**: `--format sarif` for GitHub code scanning, `--format github` annotations, and a GitHub Action
  (`otterolie/shipcard-action`) that uploads SARIF and maintains one updating PR summary comment.
- **Speed and robustness**: HTTP `Range` header probing for remote images, `--concurrency <n>`, and a 1,000-page
  benchmark script (`npm run bench`) run in CI to catch regressions.

## 0.8: deep AI discoverability (GEO) and live bot simulation

Theme: become the default check for whether a site is both share-ready and AI-search-ready.

- **Discoverability 1.1**: per-page `robots.txt` checks (not just `/`), `X-Robots-Tag` response headers on URL
  audits, sitemap vs scanned-pages diff (missing pages, 404s, redirects), canonical-vs-sitemap alignment, and basic
  `hreflang` checks.
- **Live bot User-Agent simulation (`--as <bot>`)**: fetch live URLs as `Twitterbot`, `facebookexternalhit`,
  `LinkedInBot`, `Slackbot-LinkExpanding`, or `OAI-SearchBot` to catch WAF/Cloudflare blocks and bot-specific HTML
  differences.
- **JSON-LD by type**: required and recommended properties for `Organization`, `WebSite`, `Article`/`BlogPosting`,
  `Product`/`Offer`, `LocalBusiness`, `BreadcrumbList`, and `FAQPage`.
- **AI answer previews & `llms.txt` tools**: favicon (`>=48x48`), `og:site_name`, and `apple-touch-icon` checks
  previewed in `--preview`; `llms.txt` link resolution and `shipcard llms init`; optional checks for `llms-full.txt`
  and `Accept: text/markdown` negotiation.
- **Platform cache helpers**: direct links to refresh changed URLs in Facebook Sharing Debugger and LinkedIn Post
  Inspector.

## 0.9: browser rendering and build plugins

- **Optional Playwright peer dependency**: audit SPAs whose tags are injected by JavaScript, and flag tags that exist
  only after client-side rendering (which social crawlers will not see).
- **Real card screenshots** in `--preview`.
- **Build plugins** for Vite, Astro, and Next.js that run the audit after build and enforce gates.
- **Streaming watch mode for agents**: `--watch --brief` prints NDJSON brief reports after each rebuild.

## 1.0: stable

- The JSON schema, `schemaVersion`, warning codes, MCP tool signatures, and config format are frozen, with a
  deprecation policy for future changes.
- A small docs site generated from the README, the code catalogue, and the schemas.
- Semver from here on: scoring changes only in major versions, or behind a config option.

## Ideas, not yet planned

- Batch mode across several sites with one summary (agencies, monorepos).
- Per-page score history across runs.
- Checks for `<link rel="me">`, Mastodon `fediverse:creator`, and Bluesky-specific tags.
- A "share test" page listing a site's URLs with one-click links to each platform's debugger.

Suggestions are welcome as GitHub issues. Say which version theme they fit, or why they need a new one.
