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

## 0.6 (current): MCP, source-file hints and setup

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

**3. A shorter install command**
- `npx @otterolie/shipcard` is long to type and hard to pass on by word of mouth.
- Check whether the unscoped `shipcard` name is free on npm. If it is, publish there, or publish a thin alias that
  depends on the scoped package, and use the short form in the docs. Keep the scoped package working for existing
  `.mcp.json` files.
- Done when: `npx shipcard` runs the current version, and the README, `SKILL.md`, `llms.txt` and `shipcard init`
  use it.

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

## 0.7: CI, baselines and fixes you can apply

Theme: drop shipcard into any team repo and CI pipeline in under five minutes, show every reviewer what a PR does to
the site's cards, fail only on new problems, and turn the most common fixes into changes rather than advice. Then
lock down the JSON contract with real schemas and evals.

### Goals for 0.7

1. A team can add shipcard to CI in under five minutes, see each PR's card changes in one comment, and fail only on
   new problems, never legacy pages.
2. A missing og:image comes with the framework's way to make one, not just a tag to paste.
3. Every warning code is triggered by a real fixture test, and the JSON output is validated against published schemas.
4. An offline audit of 1,000 pages finishes in under a second on a laptop, with zero new runtime dependencies.

### Work items

Items 1-5 put shipcard where a team sees it and are what bring in users, so they come first. Items 6-8 harden the
contract and can follow in a 0.7.x if the rest is ready.

**1. GitHub Action, PR comment and CI formats**
- A GitHub Action (`otterolie/shipcard-action`) that runs the audit, uploads SARIF, and keeps one updating PR
  comment instead of posting new ones. Every reviewer on the PR sees it, which makes it the best place for a team to
  find shipcard.
- The comment lists each failing page and each page whose score changed, with its score and top fix. It embeds the
  og:image when it has a public URL (for example a Vercel or Netlify preview deploy) and links the `--preview` page,
  uploaded as a workflow artifact.
- `--format sarif` for GitHub code scanning and `--format github` for `::error file=...` annotations.
- Done when: a sample PR shows inline annotations and a single updated comment, and the Action is listed on GitHub
  Marketplace.

**2. Baselines: fail only on new problems**
- `--baseline shipcard-baseline.json` compares against a saved report and exits 1 only on new issues or score drops.
- `--update-baseline` writes the current state. Issues match by page path and code so unrelated edits stay quiet.
- Done when: adding one broken page to a repo with existing warnings fails CI, while fixing an old issue prints
  progress.

**3. Config file**
- `shipcard.config.json` (and `"shipcard"` in `package.json`): target, `siteUrl`, ignore patterns, gates (`failOn`,
  `failBelow`), thresholds from `limits.ts`, platforms to skip, discovery on/off, and per-path overrides (for example
  no `jsonld-missing` under `/legal/**`).
- Published JSON Schema for editor autocomplete, plus `--print-config` to inspect the merged settings.
- Done when: every CLI flag can be set in config, CLI flags override config, and an invalid config exits 2 naming the
  bad key.

**4. `shipcard fix`: safe fixes for static HTML**
- `shipcard fix ./dist` splices safe tag fixes into static HTML files via `applyFixes`. `--dry-run` prints a unified
  diff.
- Never writes bracketed placeholders: fixes needing real copy are skipped and listed as "needs your copy". Writes
  only inside the target folder and refuses to overwrite a file changed since the audit.
- Agents already apply fixes from `--brief`. This is the same step for people who don't use one.
- Done when: running `fix` then `audit` on static fixtures clears all fixable issues, and `--dry-run` touches nothing.

**5. Say how to make the og:image, not just where to put it**
- A missing og:image is the most common failure and the biggest fix (+51 points on a bare Vite page), and today the
  fix is a tag pointing at an image that doesn't exist yet.
- When a framework is detected, the fix names that framework's way to add or generate one: for example Next.js
  `app/opengraph-image.tsx` (or a static `opengraph-image.png`), Nuxt's `nuxt-og-image` module, Hugo's `images`
  front matter, and a static file in `public/` where the framework has no built-in way. `imageSpec` stays as it is.
- Done when: each framework fixture gets a framework-specific og:image fix in the terminal, `--json` and `--brief`,
  with no new dependency.

**6. Published JSON schemas and full code coverage**
- `schema/report.schema.json` and `schema/brief.schema.json` shipped in the package and validated in tests against
  real fixture output.
- A fixture test that triggers every warning code in `CODES` at least once, plus terminal output snapshots.
- Done when: changing a report field or adding a code without updating schemas or fixtures fails `npm test`.

**7. Agent eval harness (`evals/`)**
- Broken fixture repos (Next.js App Router, Astro, Vite SPA, plain HTML, blocked `robots.txt`) that test coding
  agents end to end: turns to pass, zero shipped placeholders, and leaving intentional `robots.txt`/`noindex` blocks
  alone until confirmed.
- Done when: the eval suite runs reproducibly and gates changes to `--brief`, `SKILL.md`, and MCP tool descriptions.

**8. Speed and robustness**
- HTTP `Range` requests for remote images (reading only the header, falling back to a capped download).
- `--concurrency <n>` for pages and image fetches, plus `npm run bench` on a generated 1,000-page site in CI.
- Done when: 1,000 offline pages audit in under 1 second and remote image probes avoid downloading full multi-MB files.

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
