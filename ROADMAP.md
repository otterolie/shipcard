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

## Next patch: fixes from a live-site audit

Items 1-4 were found by auditing a deployed Next.js site with a 1,099-URL sitemap, and item 5 by an offline audit of
a static site's build folder. Each item gives wrong or missing advice, which breaks "every problem has a fix", so
these come before 0.7. Items 1 and 5 change summary scores, so list them under "Changed".

**1. Skip non-HTML URLs in sitemap audits**
- `fetchHtml` in `src/audit/sitemap.ts` treats any 2xx response as HTML. A sitemap that lists `/llms.txt` or a `.md`
  file gets them audited as pages: 6/100, "fail", and fixes such as a canonical link on `llms.txt`. They also set
  `summary.minScore` and choose the "Fixes for the shared issues" block in the terminal.
- Check `Content-Type` and skip anything that isn't `text/html` or `application/xhtml+xml`, with a new
  `SkippedPage` reason (`"not-html"`). Apply the same check to single-URL audits in `src/audit/url.ts`.
- Done when: a stubbed sitemap with a `text/plain` URL lists it as skipped, and `summary` and `actions` ignore it.

**2. Unreachable og:image: say why, and give the right fix**
- `src/image/validate.ts` adds "If this site is not deployed yet, use --offline or --no-images" to every failed
  live image fetch, including URL and sitemap audits of a deployed site. Only add it on folder audits.
- Word the message by failure: 401/403 means the server refused it and social crawlers get the same (check CDN,
  WAF or hotlink rules for that path); 404 means no file there; 5xx is a server error.
- When the tag exists but the image can't be loaded, the fix is "make this URL return the image". Today it is
  "Add a 1200x630 og:image" or "Replace og:image", with a snippet that swaps in another page's image.
- Grouped `actions` in `src/render/json.ts` key on `fix.id`, so `fix-og-image-combined` takes the label of the
  first page seen. 190 pages that had an og:image were told to "Add a 1200x630 og:image" because a page without one
  came first. Group by id and label, or give the two variants their own ids.
- Done when: a fixture whose og:image returns 403 gets an HTTP-specific message, no "not deployed" hint on URL
  audits, and an action to fix the URL rather than add a tag.

**3. Network errors name their cause**
- Node's `fetch` throws "fetch failed" and keeps the reason in `err.cause`. The CLI prints only `err.message`, so an
  audit can end with just `shipcard: fetch failed`. Show the cause (`ETIMEDOUT`, `ENOTFOUND`, `ECONNREFUSED`, or
  each address's error from an `AggregateError`) with a hint.
- A network failure while fetching an og:image is reported as `og-image-not-found`, blaming the site. Report it as a
  fetch error instead.
- Seen on Node 22.23.5: every connection timed out until the 250 ms per-address attempt limit was raised with
  `--network-family-autoselection-attempt-timeout=3000`. Try `net.setDefaultAutoSelectFamilyAttemptTimeout()` at
  CLI start-up, but confirm it on a slow network first; the failure did not reproduce later.
- Done when: a stubbed fetch that throws with a `cause` shows that cause in the terminal error, in `--json`
  `error.message`, and in image warnings.

**4. Say when a sitemap audit was cut short**
- `--max-pages` (default 50) stops silently. The report says "Pages: 200" with no sign the sitemap listed 1,099
  URLs. For a sitemap index it also stops reading child sitemaps once it has enough.
- Record the URL count in the report (for example `summary.sitemapUrls`, "at least" for an index) and print
  "200 of 1,099 sitemap URLs (raise --max-pages to scan more)".
- Done when: a stubbed sitemap larger than `--max-pages` shows both numbers in terminal and JSON output.

**5. Don't fail noindex pages for missing card tags**
- A static site's `404.html` and form `thank-you.html` carry `noindex` and no share tags, as they should. A folder
  audit fails both (23/100 and 26/100), and they set `summary.minScore`, pull down the mean, and supply the "Fixes
  for the shared issues" block. The fixes don't fit: an og:image and twitter:card for pages nobody shares, and
  `<link rel="canonical" href="https://example.com/404.html">` on an error page, which also contradicts its noindex.
- Pages whose meta robots says `noindex` or `none` keep the `meta-robots-noindex` notice, so an accidental noindex is
  still caught. Missing card tags and a missing canonical on them are not issues. Tags that are present are still
  checked: a broken og:image is still broken.
- Leave them out of `summary.score`, `minScore` and the pass/warn/fail counts, as redirect stubs already are, and
  list them as not scored (a `SkippedPage` reason `"noindex"`, or a flag on `PageReport` if they keep their issues).
- Done when: a fixture site with a noindex `404.html` that has no card tags reports no card issues or canonical fix
  for it, and its summary matches the same site without that page.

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
- In terminal output, collapse pages that share a path pattern and the same issues into one row ("190 pages under
  /compare/*: og:image returns HTTP 403") instead of one row each.
- With `--output`, print a one-line summary to stdout instead of the full report as well. A 200-page `--json` run
  currently writes 4.5 MB to stdout, which floods an agent's context.

Suggestions are welcome as GitHub issues. Say which version theme they fit, or why they need a new one.
