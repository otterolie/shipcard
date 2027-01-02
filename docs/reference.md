# Reference

The [README](https://github.com/otterolie/shipcard#readme) covers everyday use. This page has the rest.

## What it checks

**Tags.** Missing or duplicate `og:title`, `og:description`, `og:image`, `twitter:card` and canonical. Template titles such as `Vite App`, `Home` and `Untitled`. Relative, `localhost`, `http://` and `data:` URLs. Social tags that start more than 50 KB into the HTML. Titles and descriptions repeated across pages.

**Images.** Missing, unreadable, SVG or AVIF files, files over 5 MB, images under 1200x630 or far from 1.91:1, and `og:image:width` and `og:image:height` values that do not match the file.

**Search and AI access.** `robots.txt` (RFC 9309) for the whole site and for each page. Crawlers that show or cite pages (`Googlebot`, `Bingbot`, `OAI-SearchBot`, `ChatGPT-User`, `Claude-SearchBot`, `PerplexityBot`) are separate from training crawlers (`GPTBot`, `ClaudeBot`, `Google-Extended`, `CCBot`). Also the meta robots tag and `X-Robots-Tag` header (`noindex`, `nosnippet`, `noai`), JSON-LD syntax and the properties Google requires, and `<html lang>`. The sitemap and `/llms.txt` are compared with your build to find dead, `noindex`, non-canonical or unlisted URLs. Turn all of this off with `--no-discovery`.

**Platforms.** Meta (Facebook and Instagram), LinkedIn, X, Pinterest, Slack, Discord, WhatsApp, Telegram, Bluesky, Mastodon and iMessage. The cards are approximations based on each platform's rules, such as WhatsApp's 600 KB image limit.

## Scores and verdicts

A page scores 90 to 100 for a pass, 70 to 89 for a warning, and below 70 for a fail. A page with an error-level issue cannot pass. Checks that could not run, such as remote images with `--offline`, are left out of the score and lower `coverage` instead. `noindex` pages are left out of the score when several pages are audited.

**Gold** is a level above 100, and does not change the score. Every page scores 100, and the site also has image alt text, a correct declared image size, valid structured data, a sitemap, and a `robots.txt` that lets search and AI crawlers in. Problems you ignore in the config still count. A missing `llms.txt` does not.

The search and AI verdict is `Open`, `Partly blocked`, `Blocked`, or `Unknown` when `robots.txt` could not be read. It covers `robots.txt` and page tags, not firewall rules. Use `--as <bot>` to look for those.

## Options

| Flag | What it does |
| --- | --- |
| `<url> <url> ...` | Several pages of one live site in one report. For a sample of a sitemap, use `<sitemap-url> --max-pages 5` |
| `--json` / `--brief` | Full JSON report or compact agent JSON (`actions`, `sourceFiles`, `imageSpec`) |
| `--format <name>` | `terminal`, `json`, `brief`, `sarif`, `github`, or `markdown` |
| `--config <file>` / `--print-config` | Load custom config or print merged settings as JSON |
| `--site-url <url>` | Production origin (host inference, localhost dev servers, subpath sites) |
| `--as <bot>` | Fetch live URLs as a crawler (`linkedin`, `facebook`, `x`, `slack`, `openai`, `claude`, ...) |
| `--compare <file>` | Diff current run against a previous `--json` or `--brief` report |
| `--baseline <file>` / `--update-baseline` | Exit 1 only on new issues or score drops vs a saved snapshot |
| `--fail-on <warn\|fail>` / `--fail-below <n>` | Exit 1 if any page hits status or mean score is below `n` |
| `--offline` / `--no-images` / `--no-discovery` | Check local files only, skip images, or skip the search and AI checks |
| `--ignore <glob>` / `--include-redirects` | Skip matching paths (repeatable) or include meta-refresh stubs |
| `--failures-only` / `--verbose` | Hide passing pages or expand collapsed sibling-route rows |
| `--sitemap` / `--max-pages <n>` / `--concurrency <n>` | Sitemap mode, page cap (default 50), and parallelism |
| `--preview [file]` / `--embed` | Write HTML card previews (optionally inlining local images) |
| `--output <file>` / `--write <fmt>:<file>` | Write full report to disk (compact stdout), or write extra formats in one run (repeatable) |
| `--watch` / `--timeout <ms>` | Watch local target for changes, or set network timeout |
| `--no-config` / `--no-offline` | Ignore the config file, or allow live fetches when the config sets `offline` |
| `--help` / `--version` | Show help or the version |

Subcommands: `og-image [target]`, `shrink <image>`, `llms init [target]`, `fix [target]`, `mcp`, `init [dir]`, `explain [code]`, `check-image <path|url>`.

Exit codes: `0` passed, `1` a gate failed, `check-image` found errors or `shrink` could not get under the limit, `2` shipcard could not run.

With no target, shipcard looks for `dist/`, `out/`, `build/`, `public/`, `.output/`, `export/`, or prerendered Next.js HTML in `.next/server/`. In a Next.js project, an `out/` older than the last build is ignored.

## Config file

Put defaults in `shipcard.config.json`, or under `"shipcard"` in `package.json`. Flags override the config, and `shipcard --print-config` prints the merged result.

```json
{
  "$schema": "https://otterolie.github.io/shipcard/schema/config.schema.json",
  "target": "./dist",
  "siteUrl": "https://acme.dev",
  "offline": true,
  "failOn": "fail",
  "ignore": ["404.html"],
  "platforms": { "require": ["pinterest"] },
  "overrides": [{ "files": ["/legal/**"], "suppress": ["jsonld-missing"] }]
}
```

## CI without the GitHub Action

```bash
# Save today's results, then fail only on new issues or score drops
npx @otterolie/shipcard ./dist --offline --baseline shipcard-baseline.json --update-baseline
npx @otterolie/shipcard ./dist --offline --baseline shipcard-baseline.json

# GitHub annotations, SARIF 2.1.0, or Markdown for a pull request comment
npx @otterolie/shipcard ./dist --offline --format github --fail-on fail
npx @otterolie/shipcard ./dist --offline --format sarif --output shipcard.sarif
npx @otterolie/shipcard ./dist --offline --format markdown --baseline shipcard-baseline.json
```

## Agents

The MCP tools are `audit_site` (reads `shipcard.config.json`), `audit_url`, `check_image`, `explain_code`, `compare_reports`, `generate_og_image` and `generate_llms_txt`. To install only the skill, run `npx skills add otterolie/shipcard`. The hosted server at `https://shipcard.blendlines.com/mcp` has only `audit_url` and `explain_code`, for one public page at a time.

Agents can also use the CLI with `--brief`, which prints compact JSON:

```bash
# Write the report to a file and print a one-line summary
npx @otterolie/shipcard . --offline --brief --failures-only --output shipcard.json

# Compare with that report after fixing
npx @otterolie/shipcard . --offline --brief --failures-only --compare shipcard.json

# Audit a local dev server as if it were the production site
npx @otterolie/shipcard http://localhost:3000 --site-url https://acme.dev --brief

# Check one image
npx @otterolie/shipcard check-image public/og.png --json
```

When shipcard cannot run, it prints `{ "error": { "code", "message", "hint" } }`. Placeholders in suggested snippets, such as `[Page title, 10-70 characters]`, fail the audit if they are left in the HTML.

Source templates are found for Next.js, Astro, Vite, Nuxt, SvelteKit, Remix, Hugo and Eleventy.

## Library

```ts
import fs from "node:fs/promises";
import {
  audit,
  applyFixes,
  fixesForPage,
  renderTerminal,
  toBriefReport,
} from "@otterolie/shipcard";

const report = await audit("./dist", { offline: true, ignore: ["404.html"] });
console.log(renderTerminal(report, { failuresOnly: true }));

const brief = toBriefReport(report);

// Apply safe tag fixes to static HTML
const page = report.pages[0];
const html = await fs.readFile(page.source, "utf8");
await fs.writeFile(page.source, applyFixes(html, fixesForPage(page, report)));
```

Also exports `auditHtml`, `auditUrl`, `auditUrls`, `auditFolder`, `auditSitemap`, `parseSitemapXml`, `extractMeta`, `scorePage`, `validateImage`, `assessImage`, `goldStatus`, `goldGaps`, `GOLD_CODES`, `platformPreviews`, `renderPreviewHtml`, `toJsonReport`, `renderSarif`, `renderGithubAnnotations`, `renderPrComment`, `compareReports`, `evaluateBaseline`, `fixSite`, `unifiedDiff`, `generateOgImage`, `shrinkImage`, `generateLlmsTxt`, `loadConfig`, `validateConfig`, `detectFramework`, `ogImageHint`, `sourceFilesForPage`, `parseRobotsTxt`, `isAllowed`, `checkSite`, `checkPageSignals`, `initAgentSetup`, `runMcpServer`, `handleMcpMessage`, `CODES`, `lookupCode`, `CRAWLERS`, `PLATFORMS`, `OUTPUT_FORMATS`, and all TypeScript types. Framework entrypoints: `@otterolie/shipcard/astro`, `@otterolie/shipcard/vite`, and `@otterolie/shipcard/next`.
