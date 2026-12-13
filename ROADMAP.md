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

Until 0.8 the priority is a clean first run, being easy to find, and running where a team sees the results. Coverage
isn't what holds shipcard back: eleven platforms and the current crawler table are enough for now, so new platforms,
crawlers and check types wait unless users ask for them.

## 0.5: agent-ready output and discoverability

Done in 0.5.0: `--brief`, fixes and actions in JSON, a fix hint for every code, the code catalogue, robots.txt,
sitemap, llms.txt, meta robots and JSON-LD checks, scoring v2 with coverage, Node 22, and a codebase arranged so
checks, codes, platforms and crawlers are each added in one place.

## 0.6: MCP, source-file hints and setup

Done in 0.6.0, 0.6.1, 0.6.2, and 0.6.3:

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
- Live-site audit fixes (0.6.3): skip non-HTML URLs in sitemaps (`reason: "not-html"`) and reject them on single-URL
  audits; HTTP-specific unreachable `og:image` messages and distinct `fix-og-image-unreachable` actions; network fetch
  causes (`ETIMEDOUT`, `ENOTFOUND`, `AggregateError`) in CLI/MCP errors and `og-image-fetch-error`; sitemap truncation
  counts (`summary.sitemapUrls` / `sitemapUrlsPartial`); exclude `noindex`/`none` pages from summary scores and missing
  card tag checks; `pinterest-image-not-vertical` lowered to `info` with platform-table note preserved; bare framework
  names (`Astro`, `Next.js`, `Nuxt`, `Remix`, `SvelteKit`, `Gatsby`) allowed when `og:title` is set.

## Alongside 0.7: getting found

The engineering is ahead of the distribution. These items aren't tied to a release. Most are docs and listings, and
they can start now that 0.6.3 is out.

**1. Lead the README with the preview**
- The README opens with terminal output and a CLI/MCP demo. The `--preview` page, which mocks up the card on eleven
  platforms, shows what shipcard does at a glance, and it isn't shown anywhere.
- Run it on a real site, check that every mock-up looks right, and put a screenshot at the top of the README, above
  the terminal example.
- Done when: the README's first image is a `--preview` page of a real site.

**2. A docs site with one page per warning code**
- People with a broken preview search for the symptom ("og:image not showing on LinkedIn") and land on web
  checkers such as opengraph.xyz and metatags.io. shipcard is only on GitHub and npm, so search sends no one to it.
- Generate a small static site from the README and `src/codes.ts` (the source of `docs/warning-codes.md`): one page
  per code with the symptom, the cause, the fix and the `npx` command that checks for it. Audit the site with
  shipcard on every deploy. Moved up from 1.0.
- Done when: every code in `CODES` has a page, the site passes its own audit, and the README, `homepage` in
  `package.json` and `websiteUrl` in `server.json` point to it.

**3. A shorter install command (checked, blocked on npm)**
- Checked 2026-12-14: `npm view shipcard` returns 404, but publishing is rejected with `403` because `ship-card`
  (v1.0.11, last updated May 2022) already exists and npm treats punctuation variants as the same name.
- Keeping `@otterolie/shipcard` unless npm support grants a name dispute or a short alias like `shipcard-cli` is
  worth maintaining.

**4. Listings where agent users look**
- shipcard is on the Official MCP Registry and Glama. Add it to Smithery and the Cursor directory.
- Claude Code installs plugins from a marketplace. The repo has `.claude-plugin/plugin.json` but no
  `.claude-plugin/marketplace.json`, which is probably needed. Confirm, and add it if so.
- Done when: shipcard installs from each listing, and the README gives the Claude Code plugin install commands.

**5. Launch, after the next patch**
- A first run on a site that is already fine has to come back clean (next patch items 6 and 7) before anyone is
  asked to try it.
- Then post to Show HN, r/webdev, r/nextjs and dev.to, leading with the problem: an OG image that is broken on
  LinkedIn or WhatsApp and nobody noticed.
- Record npm weekly downloads and GitHub stars for the week before and the week after, to see which channel brings
  people in.
- Done when: the posts are up and the before and after numbers are written down.

## 0.7 (current): CI, baselines and fixes you can apply

Done in 0.7.0:

- CI output formats (`--format sarif`, `--format github`, `--format markdown` PR comment renderer), compact `--output`
  summary to stdout, and `.claude-plugin/marketplace.json`.
- Baselines (`--baseline`, `--update-baseline`, MCP `baselinePath`) to fail only on new issues or score drops.
- Config files (`shipcard.config.json` and `package.json#shipcard`, `--config`, `--print-config`, `platforms.skip`,
  `platforms.require`, and per-path `overrides`).
- `shipcard fix [target] [--dry-run] [--json]` for safe static HTML tag fixes without writing bracketed placeholders.
- Framework-specific `og:image` creation steps across terminal, `--json`, and `--brief`.
- Published JSON schemas (`schema/report.schema.json`, `schema/brief.schema.json`, `schema/config.schema.json`) and a
  fixture test triggering every warning code in `CODES`.
- HTTP `Range` header probing for remote images, `--concurrency <n>`, and `npm run bench` (1,000 offline pages in
  ~160 ms).

Still open for 0.7.x:

- **GitHub Action (`otterolie/shipcard-action`)** listed on GitHub Marketplace, wrapping `--format sarif`,
  `--format github`, and a single updating PR comment via `--format markdown`.
- **Agent eval harness (`evals/`)** testing coding agents end to end on broken fixture repos.

## 0.8: build plugins, deep AI discoverability and live bot checks

Theme: run inside the build with no setup, and make shipcard the single check for whether a site is both
share-ready and ready for search and AI citations.

- **Build plugins** (moved up from 0.9): an Astro integration and plugins for Vite and Next.js that run the audit
  after the build and enforce the gates from the config file. Each ecosystem's directory (Astro's integrations list,
  for example) is a place people look for tools, and a plugin needs no setup beyond installing it. No new runtime
  dependencies: ship them as subpath exports or as small packages that depend on shipcard.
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
- Done when: an Astro fixture project fails its build through the integration when a gate fails, the integration is
  listed in Astro's directory, and every new check has a warning code, a fix hint, a fixture test, and MCP/CLI
  support.

## 0.9: browser rendering and og:image generation

Theme: catch client-only JavaScript tags that real crawlers miss, and make the og:image when a site has none. Both
use optional peer dependencies, so the core install stays small.

- **Optional Playwright peer dependency**: render pages in a headless browser only when requested, and report tags
  that appear only after JavaScript runs (since social crawlers do not execute JS, those cards fail in the wild).
- **Real card screenshots** in `--preview`.
- **`shipcard og-image`**: generate a 1200x630 PNG from the page's title, site name and logo (if one is found),
  behind an optional peer dependency (for example satori with resvg). Write it to the framework's static folder and
  print the tag to add. 0.7 explains how to make the image; this makes it.
- **Streaming watch mode for agents**: `--watch --brief` prints one compact JSON line per rebuild.
- Done when: a JS-only SPA fixture flags client-only tags under `--render`, `shipcard og-image` writes a PNG that
  passes `check-image`, and the core install still needs neither a browser nor an image renderer.

## 1.0: stable

Theme: freeze the contract so teams, CI pipelines, and agents can depend on shipcard long-term.

- `schemaVersion`, JSON schemas, warning codes, exit codes, MCP tool signatures, and config format are frozen with a
  documented deprecation policy.
- The docs site (see "Alongside 0.7: getting found") also publishes the JSON schemas, the config reference and the
  deprecation policy.
- Strict semver from 1.0 on: scoring changes happen only in major versions or behind an explicit config option.

## Ideas, not yet planned

- Batch mode across several sites with one summary (agencies, monorepos).
- Per-page score history across runs.
- Checks for `<link rel="me">`, Mastodon `fediverse:creator`, and Bluesky-specific tags.
- A "share test" page listing a site's URLs with one-click links to each platform's debugger.
- In terminal output, collapse pages that share a path pattern and the same issues into one row ("190 pages under
  /compare/*: og:image returns HTTP 403") instead of one row each.
- With `--output`, print a one-line summary to stdout instead of the full report as well. A 200-page `--json` run
  currently writes 4.5 MB to stdout, which floods an agent's context.

Suggestions are welcome as GitHub issues. Say which version theme they fit, or why they need a new one.
