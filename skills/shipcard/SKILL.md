---
name: shipcard
description: Check and fix a website's social preview tags (Open Graph, X/Twitter cards) and its readiness for search engines and AI assistants (robots.txt, sitemap, llms.txt, JSON-LD) with the shipcard CLI. Use when links to a site show no image or the wrong title when shared, before launching or deploying a site, when adding og:image or meta tags, or when a site should show up in ChatGPT, Claude, Perplexity or Google answers.
---

# Fixing social cards and AI discoverability with shipcard

shipcard reads built HTML (or a local dev server / live URL) and reports, per page, what is wrong with its link
preview and how to fix it. It also checks whether search and AI crawlers can read the site.

## 0. Prefer MCP tools if available

If the `shipcard` MCP server is connected, call its tools directly (`audit_site`, `audit_url`, `check_image`,
`explain_code`, `compare_reports`) instead of shelling out. Otherwise use the CLI below.

## 1. Build the site (or start the local server for SSR)

- Static/SSG sites (Astro, Vite, Next.js static export, Nuxt generate, Hugo, 11ty): run the project build
  (`npm run build`). shipcard auto-detects `dist/`, `out/`, `build/`, `public/` or `.output/` from the project root.
- SSR apps without static HTML (Next.js App Router `.next/`, SvelteKit SSR, Remix): start the local server and audit
  `http://localhost:3000 --site-url https://your-production-domain.com --brief`.

## 2. Run shipcard with --brief --failures-only

```bash
npx @otterolie/shipcard . --offline --brief --failures-only > shipcard.json
```

- `--offline` checks local images in the build folder without fetching remote URLs.
- `--brief` prints compact JSON (`schemaVersion: "1"`) with grouped `actions`, `framework` + `sourceFiles`,
  `imageSpec` (when an OG image is missing/invalid), and `discoverability`.
- `--failures-only` omits passing pages from `pages[]` to save context tokens on large sites.
- Exit code `2` means shipcard could not run; read `error.message` and `error.hint`.

## 3. Work through the report

1. Start with `actions[]`. They are grouped by fix across pages (biggest score gain first) and include `sourceFiles`
   when a framework is detected.
2. Check `pages[].issues` for page-specific errors/warnings (`code`, `message`, `hint`, and `sourceFiles`). Need
   details on a code? Run `npx @otterolie/shipcard explain <code> --json`.
3. Check `discoverability.warnings` for site-wide problems: `robots.txt` blocking search/AI crawlers, missing
   `sitemap.xml`, or missing/invalid `llms.txt`.

Where to make the change:

- **Generated sites**: never patch files inside `dist/` or `out/` — they get overwritten on the next build. Edit the
  files listed in `sourceFiles` / `framework.metadataFiles` (Next.js `metadata` / `generateMetadata`, Astro layout
  `<head>`, Nuxt `useSeoMeta`, SvelteKit `<svelte:head>`, Vite `index.html`).
- **SPA client-only shells**: if `spa-client-only-shell` is flagged, do NOT add `document.title` or client-side meta
  tags — social crawlers do not execute JS. Put tags in static HTML, SSR, or edge middleware.
- **No placeholders**: replace every bracketed placeholder (e.g. `[Page title, 10-70 characters]`,
  `[your-domain.com]`) with real copy and the site's real `https://` URL. shipcard fails pages that ship placeholders.
- **OG images**: use `imageSpec` (1200x630 PNG/JPEG/WebP, <= 5 MB, <= 600 KB for WhatsApp). After creating or
  resizing an image, verify it immediately with `npx @otterolie/shipcard check-image public/og.png --json`. If the
  site has no social image and you cannot generate one, tell the user — do not invent a URL.
- **Safety**: do not unblock crawlers in `robots.txt` or remove `noindex` without asking the user first (blocking is
  often intentional on staging or private apps).

## 4. Rebuild and verify progress

```bash
npx @otterolie/shipcard . --offline --brief --failures-only --compare shipcard.json --fail-on fail
```

Stop when the exit code is `0`, `summary.minScore` meets the goal (`90+` is a pass), and `diff.newIssues` is empty.

## 5. After deploying, check the live site

```bash
npx @otterolie/shipcard https://example.com/sitemap.xml --brief --failures-only
```

Without `--offline`, shipcard fetches live images, `robots.txt`, `sitemap.xml`, and `llms.txt`.

Platforms cache previews: LinkedIn for ~7 days (refresh via Post Inspector), Facebook until re-scraped with the
Sharing Debugger. Remind the user when an old cached preview may still appear.
