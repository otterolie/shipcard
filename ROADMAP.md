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
- **Made for agents as much as people.** Stable codes, `--brief` JSON, exit codes that mean one thing, and docs
  that ship with the package.
- **Small.** Two runtime dependencies today. A new one has to remove more work than it adds.
- **Stable contract.** Codes and JSON fields are only renamed with a deprecation period. Scoring changes are listed
  under "Breaking" in the changelog.

## 0.5 (this release): agent-ready output and discoverability

Done: `--brief`, fixes and actions in JSON, a fix hint for every code, the code catalogue, the robots.txt, sitemap,
llms.txt, meta robots and JSON-LD checks, scoring v2 with coverage, Node 22, and a codebase arranged so checks,
codes, platforms and crawlers are each added in one place.

## 0.6: fix it, don't just flag it

Theme: go from "here is what's wrong" to "here is the change, made for you, in the right file", and make shipcard
easy to run in CI and to configure.

### Goals for 0.6

1. An agent can take a failing Next.js, Astro or Vite site to a pass using only shipcard's output, without opening
   the README.
2. A team can add shipcard to CI in under five minutes, and it only fails on new problems.
3. No new runtime dependency, and an offline audit of 1,000 pages finishes in under a second on a laptop.
4. Every warning code has a test that triggers it, and the JSON output has a published schema.

### Work items

**1. `shipcard fix`: apply fixes to local HTML**
- `shipcard fix ./dist` applies the tag fixes to built HTML files using the existing `applyFixes`.
  `--dry-run` prints a unified diff instead.
- Never writes bracketed placeholders: fixes that need real text are listed as "needs your copy" and skipped.
- Writes only inside the target folder, and refuses to run if a file changed since the audit.
- Done when: running fix then audit on the test fixtures leaves no fixable issue, and `--dry-run` changes nothing
  on disk.

**2. Source hints for frameworks**
- Detect the framework from the project around the build folder (`next.config.*`, `astro.config.*`,
  `nuxt.config.*`, `svelte.config.*`, `vite.config.*` with `index.html`, Hugo, Eleventy).
- Add `source` hints to fixes in `--brief`: where the tag comes from and the idiomatic way to set it. For example
  "Next.js App Router: set `metadata.openGraph.images` in `app/blog/[slug]/page.tsx` or `generateMetadata`".
- A table of framework rules in `src/frameworks/`, in the same style as `platforms/rules.ts`.
- Done when: each supported framework has a fixture build and a test that checks the hint.

**3. Config file**
- `shipcard.config.json` (and the `"shipcard"` key in package.json): target, ignore patterns, gates (`failOn`,
  `failBelow`), thresholds from `limits.ts`, platforms to skip, discovery on/off, and per-path overrides (e.g. no
  JSON-LD warning under `/legal/**`).
- A JSON Schema for the config, published in the package, so editors autocomplete it.
- CLI flags override the file. `--print-config` shows the merged result.
- Done when: every CLI option can be set in the file, and an invalid config fails with exit 2 and a message naming
  the bad key.

**4. Baselines: fail only on new problems**
- `--baseline shipcard-baseline.json` compares against a saved report and fails only on new issues or score drops.
- `--update-baseline` writes the current state.
- Issues are matched by page path and code, so editing an unrelated page doesn't change them.
- Done when: adding one broken page to a site with old issues fails CI, and fixing an old issue is reported as
  progress.

**5. CI integrations**
- `--format sarif` for GitHub code scanning, with each issue pointing at its HTML file.
- `--format github` prints `::error file=...` annotations.
- A GitHub Action (`otterolie/shipcard-action`) that runs the audit, uploads SARIF and posts one summary comment
  per PR, updated rather than repeated.
- Done when: a sample repo shows annotations on the PR diff and a single updating comment.

**6. A published JSON contract**
- `schemaVersion` in `--json` and `--brief` output.
- `schema/report.schema.json` and `schema/brief.schema.json`, generated from `src/types.ts` and checked in tests
  against real output.
- Done when: a test validates the fixtures' output against the schemas, and changing a type without updating the
  schema fails the build.

**7. Discoverability 1.1**
- Check each audited page against robots.txt, not just the site root, so a blocked `/blog/` shows up on those pages.
- Read the `X-Robots-Tag` header on URL audits (noindex sent as a header instead of a tag).
- Compare the sitemap with what was scanned: pages missing from the sitemap, and sitemap URLs that 404 or redirect.
- Check that each canonical URL matches the URL in the sitemap.
- Basic `hreflang` checks: reciprocal links and valid language codes.
- Done when: each new check has a code, a hint and a fixture test.

**8. Coverage of every code**
- A test fixture that triggers each warning code at least once, checked by a test that compares against `CODES`.
- Snapshot tests of terminal output for single-page, multi-page and discoverability reports.

**9. Speed and robustness**
- Read only the image header for remote images (HTTP range requests, falling back to a capped download).
- `--concurrency <n>` for pages and image fetches.
- A benchmark script (`npm run bench`) with a generated 1,000-page site, run in CI to catch slowdowns.

### Not in 0.6

- Rendering JavaScript (0.8).
- Generating og:images. shipcard says what is wrong with an image; making one is another tool's job.

## 0.7: richer structured data and AI answer previews

- **JSON-LD by type**: required and recommended properties for Organization, WebSite, Article/BlogPosting,
  Product/Offer, LocalBusiness, BreadcrumbList and FAQPage, following schema.org and the search engines' rich
  result docs.
- **How a link appears in AI answers**: favicon present and at least 48x48, `og:site_name`, `apple-touch-icon` and
  a sensible title, previewed in `--preview` next to the social cards.
- **llms.txt tools**: check that its links resolve; `shipcard llms init` drafts an llms.txt from the sitemap and
  page titles, with placeholders the user must replace.
- **Platform cache helpers**: for each changed URL, the link to refresh it in the Facebook Sharing Debugger and
  LinkedIn Post Inspector.

## 0.8: pages built in the browser

- Optional rendering with Playwright (a peer dependency, installed only if wanted) for single-page apps whose tags
  are added by JavaScript.
- Report tags that exist only after rendering. Most social crawlers don't run JavaScript, so those cards will be
  broken.
- Real screenshots of each card mock-up in `--preview`.

## 0.9: where agents and builds already are

- **MCP server** (`shipcard mcp`) with `audit`, `brief`, `fix` and `explain_code` tools, so coding agents can call
  shipcard directly.
- **Build plugins** for Vite, Astro and Next.js that run the audit after build and fail it on gate failures.
- **Watch mode for agents**: `--watch --brief` prints a new brief report after each rebuild.

## 1.0: stable

- The JSON schema, codes and config format are frozen, with a deprecation policy for anything that changes later.
- A small docs site generated from the README, the code catalogue and the schemas.
- Semver from here on: scoring changes only in major versions, or behind a config option.

## Ideas, not yet planned

- Batch mode across several sites with one summary (agencies, monorepos).
- Per-page history of scores across runs.
- Checks for `<link rel="me">`, Mastodon `fediverse:creator` and Bluesky-specific tags.
- A "share test" page that lists a site's URLs with one-click links to each platform's debugger.

Suggestions are welcome as GitHub issues. Say which version theme they fit, or why they need a new one.
