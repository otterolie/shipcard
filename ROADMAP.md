# Roadmap

What shipcard is working towards, in the order it makes sense to build it. Each version has a theme, and each item
says what "done" means so it can be picked up and finished. Plans change; [CHANGELOG.md](CHANGELOG.md) records what
actually shipped.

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

Right now the engineering is ahead of distribution. Before 0.8 the priority is getting shipcard in front of
developers and coding agents, putting it where teams see results on every PR, and closing the last small gaps between
the CLI and MCP server. Eleven platforms and the current crawler table are enough for now, so new platforms and
crawlers wait unless users ask for them.

## Shipped (0.5 to 0.7.0)

- **0.5.0**: `--brief`, fixes and grouped actions in JSON, a fix hint for every code, `docs/warning-codes.md`,
  robots.txt (RFC 9309), sitemap, llms.txt, meta robots and JSON-LD checks, scoring v2 with `coverage`, and Node 22.
- **0.6.0 to 0.6.3**: built-in stdio MCP server (`shipcard mcp`) published to the Official MCP Registry and Glama,
  `shipcard init`, Claude Code plugin, framework detection and source-file mapping (Next.js App and Pages Router,
  Astro, Vite, Nuxt, SvelteKit, Remix, Hugo, Eleventy), `--site-url`, SPA shell and placeholder URL guards,
  `check-image`, `explain`, `--compare`, and live-site audit fixes (skipping non-HTML sitemap URLs, HTTP-specific
  unreachable `og:image` fixes, network error causes, sitemap truncation counts, excluding `noindex` pages from card
  scoring, Pinterest lowered to `info`, and bare framework titles allowed when `og:title` is set).
- **0.7.0**: config files (`shipcard.config.json` and `package.json#shipcard`, `--config`, `--print-config`,
  `platforms.skip` / `platforms.require`, per-path `overrides`), `shipcard fix [target] [--dry-run]`, baselines
  (`--baseline`, `--update-baseline`, MCP `baselinePath`), CI formats (`--format sarif | github | markdown`),
  framework-specific `og:image` creation steps, compact `--output` stdout summary, `.claude-plugin/marketplace.json`,
  published JSON schemas (`schema/`), full warning-code fixture coverage, HTTP `Range` image probing, `--concurrency`,
  and `npm run bench` (1,000 offline pages in ~160 ms).

## Next: distribution and getting found

Not tied to a code version. These are the highest-leverage things to do right after 0.7.0.

**1. Lead the README with the `--preview` page**
- The README opens with terminal output and a CLI/MCP diagram. The `--preview` page, which mocks up the card on
  eleven platforms, shows what shipcard does in two seconds, and it isn't shown anywhere yet.
- Run `--preview` on a real site, check that every platform mock-up looks sharp, and put a screenshot at the top of
  `README.md`, above the terminal example.
- Done when: the README's first image is a real `--preview` screenshot.

**2. Static docs site with one page per warning code**
- People with a broken preview search for the symptom ("og:image not showing on LinkedIn", "WhatsApp not showing
  link preview") and land on web checkers like opengraph.xyz and metatags.io. shipcard is only on GitHub and npm, so
  search sends no one to it.
- Generate a small static site from `README.md`, `src/codes.ts`, and `schema/`: one page per warning code with the
  symptom, the cause, the fix, and the exact `npx` command that checks for it, plus the config reference and hosted
  JSON schemas. Audit the site with shipcard on every deploy.
- Done when: every code in `CODES` has its own page, the site scores 100 on its own audit, and `README.md`,
  `package.json#homepage`, and `server.json#websiteUrl` point to it.

**3. GitHub Action (`otterolie/shipcard-action`)**
- `--format sarif`, `--format github`, `--format markdown`, and `--baseline` are all in 0.7.0. Wrap them in a thin
  GitHub Action that runs the audit, uploads SARIF to Code Scanning, uploads `--preview` as a workflow artifact, and
  keeps one updating PR comment (`<!-- shipcard-report -->`) instead of posting a new comment per push.
- Every reviewer on a PR sees it, which is the cleanest organic distribution channel for a CI tool.
- Done when: a sample PR shows inline source-file annotations and a single updated PR comment, and the Action is
  listed on GitHub Marketplace.

**4. Agent directory listings**
- shipcard is already on the Official MCP Registry (`io.github.otterolie/shipcard`), Glama, and ships
  `.claude-plugin/marketplace.json` for Claude Code.
- Submit to Smithery, the Cursor MCP directory, and mcp.so so developers searching inside those tools find it.
- Done when: shipcard installs cleanly from each listing.

**5. Shorter npm name (optional)**
- Unscoped `shipcard` returns 404 on lookup, but publishing gets a `403` because `ship-card` (v1.0.11, May 2022)
  already exists and npm blocks punctuation variants.
- Open a similarity-filter review ticket with npm support asking for an exception to publish the unused `shipcard`
  name without touching `ship-card`. If declined, keep `@otterolie/shipcard` (or revisit a thin alias only if users
  ask for it).
- Done when: npm support resolves the ticket (either `npx shipcard` works or we close this out and stay scoped).

**6. Launch posts**
- With 0.6.3 and 0.7.0 live, a first run on a healthy site comes back clean and teams have baselines, config files,
  and CI formats ready on day one.
- Post to Show HN, r/webdev, r/nextjs, and dev.to, leading with a real problem: an OG image that silently broke on
  LinkedIn or WhatsApp and how one command catches it before deploy.
- Record npm weekly downloads and GitHub stars for the week before and after so we know which channels work.
- Done when: the posts are live and the before/after numbers are written down.

## 0.7.x: polish, agent parity and evals

Small, focused follow-ups that tighten 0.7 without waiting for 0.8.

**1. MCP parity with config files and URL baselines**
- Today the CLI auto-loads `shipcard.config.json` and `package.json#shipcard` (picking up `ignore`, `siteUrl`,
  `platforms`, `overrides`, `baseline`), while MCP `audit_site` does not.
- Have MCP `audit_site` load the repo's config file automatically (with explicit tool arguments overriding config),
  add `baselinePath` to `audit_url`, and expose a read-only `fix_preview` (or `dryRun` fix summary) if agents need it.
- Done when: running MCP `audit_site` in a repo with `shipcard.config.json` applies the same `ignore`, `platforms`,
  and `overrides` as the CLI.

**2. `shipcard init --config` and `shipcard init --ci`**
- `shipcard init` wires `.mcp.json`, the agent skill, and `AGENTS.md`. Adding `--config` generates a starter
  `shipcard.config.json` pre-filled with the detected framework's build folder and inferred `siteUrl`, and `--ci`
  writes a minimal `.github/workflows/shipcard.yml` using baselines and PR annotations.
- Done when: `shipcard init --config --ci` in an Astro or Next.js fixture produces valid config and workflow files
  with zero manual edits required.

**3. Collapse repeated path patterns in terminal output**
- On large sites (hundreds of pages under `/compare/*` or `/blog/*`), printing one row per page buries the actual
  issues. Group pages sharing a path prefix and identical status/issues into one summary row (for example
  `190 pages under /compare/*: og:image returns HTTP 403`) with a `--verbose` flag to expand them.
- Done when: a 200-page fixture with one shared failure prints under 40 lines in the terminal by default.

**4. Benchmark gate in CI**
- `npm run bench` runs 1,000 offline pages in ~160 ms locally. Add it to `.github/workflows/ci.yml` with a generous
  `BENCH_MAX_MS=1000` budget so performance regressions get caught on PRs.
- Done when: CI runs `npm run bench` on every PR and fails if 1,000 offline pages take over 1 second.

**5. Agent eval harness (`evals/`)**
- Broken fixture repos (Next.js App Router, Astro, Vite SPA, plain HTML, blocked `robots.txt`) that test coding
  agents end to end: turns to pass, zero shipped placeholders, editing source files instead of `dist/`, and leaving
  intentional `robots.txt` / `noindex` blocks alone until confirmed.
- Done when: the eval suite runs reproducibly and gates changes to `--brief`, `SKILL.md`, and MCP tool descriptions.

## 0.8: build plugins, deep AI discoverability and live bot checks

Theme: run inside the build with almost no setup, and make shipcard the single check for whether a site is both
share-ready and ready for search and AI citations.

**1. Framework build plugins (Astro, Vite, Next.js)**
- An Astro integration (`shipcard/astro`), a Vite plugin (`shipcard/vite`), and a Next.js post-build helper that run
  the audit automatically after build and enforce gates from `shipcard.config.json`.
- Ecosystem directories (such as Astro's integrations list) are where developers browse for tools, and a plugin needs
  no CI wiring beyond installing it.
- Keep zero new runtime dependencies by shipping them as subpath exports (or thin wrapper packages).
- Done when: an Astro fixture project fails its build through the integration when a gate fails, and the integration
  is submitted to Astro's directory.

**2. Discoverability 1.1 (per-page robots, headers, sitemap diff)**
- Test every audited page path against `robots.txt` (not just `/`).
- Read `X-Robots-Tag` response headers on URL and sitemap audits so header-level `noindex` / `nosnippet` is caught
  the same way as `<meta name="robots">`.
- Diff scanned build pages against `sitemap.xml` (pages missing from the sitemap, dead URLs in the sitemap,
  canonical-vs-sitemap mismatches) and validate basic `hreflang` links.
- Done when: a fixture with a blocked `/docs/` path in `robots.txt`, an `X-Robots-Tag: noindex` URL, and a stale
  sitemap entry reports each with a code, fix hint, and fixture test.

**3. Live bot User-Agent simulation (`--as <bot>`)**
- Fetch live URLs as `Twitterbot`, `facebookexternalhit`, `LinkedInBot`, `Slackbot-LinkExpanding`, `OAI-SearchBot`,
  or `Claude-SearchBot` to catch Cloudflare/WAF blocks or bot-specific HTML differences that normal fetches miss.
- Done when: a stubbed server that returns 403 or different HTML to `LinkedInBot` is flagged clearly under
  `--as linkedin`.

**4. JSON-LD validation by `@type`**
- Check required and recommended properties for common schema.org types: `Organization`, `WebSite`,
  `Article` / `BlogPosting`, `Product` / `Offer`, `LocalBusiness`, `BreadcrumbList`, and `FAQPage`.
- Done when: missing required fields on each supported type emit a concrete warning with a fix hint, without flagging
  unrelated custom schema properties.

**5. AI answer previews, favicons and `llms.txt` tooling**
- Check favicon (`>=48x48`), `apple-touch-icon`, and `og:site_name`, and render a Google / AI answer citation
  preview alongside the eleven social cards in `--preview`.
- Verify links inside `llms.txt` actually resolve, add `shipcard llms init` to scaffold a valid `/llms.txt` from a
  built site or sitemap, and add optional checks for `llms-full.txt` and `Accept: text/markdown`.
- Done when: `shipcard llms init ./dist` writes an `/llms.txt` that passes shipcard's own check, and broken links in
  `llms.txt` are reported.

**6. Platform cache-refresh links**
- Include direct links to refresh changed URLs in Facebook Sharing Debugger and LinkedIn Post Inspector in terminal,
  `--preview`, and `--format markdown` PR comments.
- Done when: live URL and `--site-url` reports include working debugger links for changed or audited URLs.

## 0.9: browser rendering and og:image generation

Theme: catch client-only JavaScript tags that real crawlers miss, and generate a real `og:image` when a site has
none. Both sit behind optional peer dependencies so the core install stays tiny.

**1. Client-only tag detection (`--render` via optional Playwright)**
- Render pages in headless Chromium only when `--render` is passed, diff the raw static HTML against the post-JS
  DOM, and report tags that appear only after JavaScript runs (since social crawlers don't execute JS, those cards
  break in the wild).
- Done when: a JS-only SPA fixture flags client-injected `og:*` tags under `--render`, and running without `--render`
  never requires Playwright.

**2. Real card screenshots in `--preview`**
- Optional visual verification using Playwright to capture rendered card previews alongside the HTML mock-ups.
- Done when: `--preview --screenshots` embeds captured PNG previews when Playwright is installed.

**3. `shipcard og-image`: generate a real 1200x630 PNG**
- Generate a clean 1200x630 PNG from the page's title, site name, and logo (if found) behind optional peer
  dependencies (`satori` + `@resvg/resvg-js`). Write it to the detected framework's static folder (`public/`,
  `static/`, or `app/opengraph-image.png`) and print the tag to add. 0.7 explains how to make one; 0.9 makes it.
- Done when: `shipcard og-image` writes a PNG that passes `shipcard check-image` with zero errors, and the core
  install still needs no image renderer.

**4. Streaming watch mode for agents (`--watch --brief`)**
- Emit one compact NDJSON line per rebuild so long-running agents and IDE tasks can react to edits incrementally
  without re-parsing terminal output.
- Done when: modifying a watched HTML file emits a single parseable JSON line per rebuild.

## 1.0: stable

Theme: freeze the contract so teams, CI pipelines, and coding agents can depend on shipcard long-term.

- Freeze `schemaVersion`, JSON schemas (`report`, `brief`, `config`), warning codes, exit codes, MCP tool signatures,
  and config format with a written deprecation policy.
- Publish the schemas, config reference, warning-code pages, and deprecation policy on the docs site.
- Strict semver from 1.0 on: scoring changes happen only in major versions or behind an explicit config option.

## Ideas, not yet planned

- Batch mode across several sites with one combined summary (agencies, monorepos).
- Per-page score history across runs.
- Checks for `<link rel="me">`, Mastodon `fediverse:creator`, and Bluesky-specific tags.
- A "share test" page listing a site's URLs with one-click links to each platform's debugger.
- Custom threshold overrides from `limits.ts` inside `shipcard.config.json` (only if teams ask for non-default
  title/description/image limits).

Suggestions are welcome as GitHub issues. Say which version theme they fit, or why they need a new one.
