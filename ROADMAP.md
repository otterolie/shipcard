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

The bottleneck is people finding shipcard, not features. On 27 December 2026 it had 7 GitHub stars, no issues or pull
requests from anyone else, and roughly 20 to 50 npm downloads on a day without a release. Work that puts shipcard in
front of developers, or makes a first run more trustworthy, comes before new checks.

## Shipped

[CHANGELOG.md](CHANGELOG.md) has the detail. In short: agent output and MCP (0.5 to 0.6), config, `fix`, baselines and
CI formats (0.7), Astro and Vite plugins, `og-image`, `llms init`, per-page robots.txt and `--as <bot>` (0.8),
hardening (0.9), cross-file consistency and JSON-LD checks (0.10), live web scanner & preview polish (0.11 to 0.13),
multi-URL audits and compact JSON (0.14), fairer image scoring (0.15), and **Gold** — the level above 100 for
everything around the link preview (0.16).

## Next: get found

**1. GitHub Action** ([`otterolie/shipcard-action`](https://github.com/otterolie/shipcard-action))
- Done: `v1` is on [GitHub Marketplace](https://github.com/marketplace/actions/shipcard-link-preview-check), with a
  [sample pull request](https://github.com/otterolie/shipcard-action/pull/1).

**2. Listings**
- Listed: the official MCP Registry and [Glama](https://glama.ai/mcp/servers/otterolie/shipcard).
- Waiting on others: [`awesome-mcp-servers`](https://github.com/punkpeye/awesome-mcp-servers/pull/21409) (open since
  1 December 2026) and Astro's integrations library, which adds npm packages with the `astro-integration` keyword itself.
- To submit: the Cursor marketplace (`.cursor-plugin/plugin.json` is ready) and mcp.so.
- Skipped: Smithery (now part of Arcade, publishing docs are gone) and PulseMCP (submissions are paused).
- Done when: shipcard installs cleanly from each listing.

**3. A launch post built on data**
- Audit the home pages of about 100 well-known sites and publish what breaks. A first look at 18 already found an
  8.96 MB `og:image`, declared image sizes that don't match the file, duplicate `og:title` tags and `http://` images.
- Contact sites before naming them for anything embarrassing, respect robots.txt, and fetch each page once.
- Done when: the post is live on Show HN, r/webdev and dev.to, with stars and downloads recorded a week before and after.

## Then: trust

**1. Real-site regression set (`evals/sites/`)**
- Saved HTML from about 20 varied sites with reviewed expected findings, run offline in CI. Checking real sites by hand
  found four false positives or missed pages that the unit tests did not.
- Done when: a change that adds or removes a finding on any saved site shows up in the test diff.

**2. Agent evals (`evals/agents/`)**
- Broken fixture repos (Next.js, Astro, Vite, plain HTML, blocked robots.txt) that measure turns to pass, shipped
  placeholders, edits to source rather than `dist/`, and leaving intentional blocks alone.
- Done when: results gate changes to `--brief`, `SKILL.md` and the MCP tool descriptions.

## Later, when users ask

- **Client-only tags (`--render`, optional Playwright).** Compare raw HTML with the DOM after JavaScript. Done when: an
  SPA that injects `og:*` is flagged and the core install never needs Playwright.
- **Next.js post-build helper.** Astro and Vite have plugins; Next.js needs a script step.
- **Icons and site name.** Favicon, `apple-touch-icon` and `og:site_name`.
- **`hreflang` checks.** Return links and valid language codes.
- **`--watch --brief`.** One JSON line per rebuild.
- **Batch mode across sites** for agencies and monorepos. Several pages of one site already work.

## Not doing

- **`FAQPage`, `Article` and `Organization` property checks.** Google removed FAQ rich results in May 2026 and requires
  no properties for the other two, so a warning would not change anything for the user.
- **New platforms or crawlers** without a user asking.
- **Card screenshots in `--preview`.** The HTML mock-ups cover it without a browser.

## 1.0: stable

- Freeze `schemaVersion`, the JSON schemas, warning codes, exit codes, MCP tool signatures and config format, with a
  written deprecation policy on the docs site.
- Strict semver from then on: scoring changes only in major versions or behind a config option.
- Not before the regression set exists and at least a few outside projects run shipcard in CI.

Suggestions are welcome as GitHub issues.
