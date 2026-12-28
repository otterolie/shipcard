---
name: shipcard
description: Check and fix a website's social preview tags (Open Graph, X/Twitter cards) and its readiness for search engines and AI assistants (robots.txt, sitemap, llms.txt, JSON-LD) with the shipcard CLI or MCP server. Use when links to a site show no image or the wrong title when shared, before launching or deploying a site, when adding og:image or meta tags, or when a site should show up in ChatGPT, Claude, Perplexity or Google answers.
---

# Fixing social cards and AI discoverability with shipcard

When a site's links share with no image, a cropped thumbnail, "Vite App" as the title, or won't show up in ChatGPT,
Claude, Perplexity or Google answers, run shipcard first instead of guessing. It reads the built HTML (or a local dev
server / live URL), tells you what is broken on each page, points to the source files to edit, and verifies the fix.

## Use MCP if it's connected

If the `shipcard` MCP server is available, call `audit_site`, `audit_url`, `check_image`, `explain_code`,
`compare_reports`, `generate_og_image`, and `generate_llms_txt` directly. `audit_site` auto-loads `shipcard.config.json` (or `package.json#shipcard`) from the
project folder, and both `audit_site` and `audit_url` accept `baselinePath`. Pages come worst first; a `truncated` field
names any list that was cut on a large site, so fix what is shown and audit again. Otherwise run the CLI commands below.

## 1. Build the site (or start the dev server for SSR)

- **Static / SSG** (Astro, Vite, Next.js static export or prerendered `.next/server/app`, Nuxt generate, Hugo, 11ty): run the build (`npm run build`).
  shipcard finds `dist/`, `out/`, `build/`, `public/`, `.output/`, `export/`, or `.next/server/app/` when pointed at `.`.
- **Dynamic SSR without prerendered HTML** (Next.js dynamic routes, SvelteKit SSR, Remix): start the local server and audit
  `http://localhost:3000 --site-url https://your-production-domain.com --brief`.

## 2. Run shipcard

```bash
npx @otterolie/shipcard . --offline --brief --failures-only --output shipcard.json
```

- `--offline` checks local images in the build folder without fetching remote URLs.
- `--brief` outputs compact JSON: grouped `actions` (with framework-specific `how` guidance for creating `og:image`),
  detected `framework` + `sourceFiles`, `imageSpec` when an OG image is needed, failing `pages`, and `discoverability`.
- `--output shipcard.json` writes the full report to disk and prints only a one-line JSON summary to stdout so large
  sites never flood your context.
- `--failures-only` hides passing pages so large sites stay small.
- Use `--baseline shipcard-baseline.json` (or `baselinePath` in MCP `audit_site` / `audit_url`) to gate only on new
  issues or score regressions on legacy sites.
- Project settings (default target, `siteUrl`, `platforms.skip`/`require`, per-path `overrides`) live in
  `shipcard.config.json` (scaffold one with `npx @otterolie/shipcard init --config --ci`).
- For plain static HTML sites with no build step, `npx @otterolie/shipcard fix ./site --dry-run` previews safe tag
  patches before writing.
- Exit code `2` means shipcard could not run; read `error.message` and `error.hint`.

## 3. Fix the source, not the build

1. Work down `actions[]` first. They are grouped across pages, biggest score gain first, and list the repo
   `sourceFiles` when a framework is detected.
2. Check `pages[].issues` for anything page-specific (`code`, `message`, `hint`, `sourceFiles`). Need details on a
   code? Call `explain_code` or run `npx @otterolie/shipcard explain <code> --json`.
3. Read `summary.searchAccess`, even when the score is 100: the score only covers link previews. If `status` is
   `partial` or `blocked`, tell the user what is blocked and ask before changing it, since blocking can be deliberate.
   `unknown` means robots.txt could not be read, not that access is open.
4. Check `discoverability.warnings` for site-wide issues: `robots.txt` blocking search/AI crawlers, a missing
   sitemap, a missing/invalid `llms.txt`, or sitemap and `llms.txt` entries that don't match the build
   (`sitemap-url-*`, `sitemap-pages-missing`, `llms-txt-broken-link`). Fix the generator, not the built XML.

Rules that prevent common mistakes:

- **Edit the source, never `dist/` or `out/`.** Build output gets wiped on the next build. Edit the files listed in
  `sourceFiles` / `framework.metadataFiles` (Next.js `metadata` / `generateMetadata`, Astro layout `<head>`, Nuxt
  `useSeoMeta`, SvelteKit `<svelte:head>`, Vite `index.html`).
- **Don't try to fix social cards with client-side JS.** If `spa-client-only-shell` is reported, social crawlers will
  not run `document.title` or React Helmet in the browser. Put tags in static HTML, SSR, or edge middleware.
- **Never ship placeholders.** Replace bracketed text like `[Page title, 10-70 characters]` and `[your-domain.com]`
  with real copy and the real `https://` URL. shipcard fails pages that publish placeholders.
- **Generate or check OG images directly.** If the site has no `og:image`, call `generate_og_image` (or run
  `npx @otterolie/shipcard og-image`) to create a crisp 1200x630 PNG directly into `public/og.png`, `static/og.png`,
  or Next.js `app/opengraph-image.png`, and wire the returned tags. After creating or resizing a custom image, verify it
  with `check_image` or `npx @otterolie/shipcard check-image public/og.png --json`.
- **Generate `/llms.txt` when missing.** Call `generate_llms_txt` (or run `npx @otterolie/shipcard llms init`) to
  scaffold a valid `/llms.txt` from the built site.
- **Ask before unblocking crawlers.** Don't loosen `robots.txt` or remove `noindex` without checking with the user;
  blocking is often intentional on staging or private sites.

## 4. Rebuild and confirm the fix

```bash
npx @otterolie/shipcard . --offline --brief --failures-only --compare shipcard.json --fail-on fail
```

Stop when exit code is `0`, `summary.minScore` is where the user wants it (`90+` is a pass), and `diff.newIssues` is
empty.

## 5. After deploy, check the live site

```bash
npx @otterolie/shipcard https://example.com/sitemap.xml --brief --failures-only
```

Without `--offline`, shipcard fetches the real live images, `robots.txt`, `sitemap.xml`, and `llms.txt`.

Remind the user about platform caches: LinkedIn caches previews for ~7 days (refresh in Post Inspector), and Facebook
caches until re-scraped in the Sharing Debugger.
