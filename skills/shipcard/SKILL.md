---
name: shipcard
description: Check and fix a website's social preview tags (Open Graph, X/Twitter cards) and its readiness for search engines and AI assistants (robots.txt, sitemap, llms.txt, JSON-LD) with the shipcard CLI. Use when links to a site show no image or the wrong title when shared, before launching or deploying a site, when adding og:image or meta tags, or when a site should show up in ChatGPT, Claude, Perplexity or Google answers.
---

# Fixing social cards and AI discoverability with shipcard

shipcard reads built HTML and reports, per page, what is wrong with its link preview and how to fix it. It also
checks whether search and AI crawlers are allowed to read the site.

## 1. Build the site and find the output folder

Run the project's build (`npm run build` or similar). The output is usually `dist/`, `out/`, `build/`, `public/` or
`.output/`. shipcard finds these on its own if you point it at the project root.

## 2. Run shipcard with --brief

```bash
npx @otterolie/shipcard ./dist --offline --brief > shipcard.json
```

- `--offline` checks images that exist in the build folder and skips fetching anything remote. Use it before deploy.
- `--brief` prints compact JSON made for agents. See docs/json-output.md for every field.
- Exit code 2 means shipcard could not run; read `error.message` and `error.hint`.

## 3. Work through the report

1. Start with `actions`. They are sorted by score gain and grouped across pages. Each has `files` (the built HTML it
   applies to) and often a `snippet`, the exact tag to add to `<head>`.
2. Then go through `pages[].issues`. Each issue has a `code`, a `message` with the page's actual values, and a
   `hint` saying what to change.
3. Then go through `discoverability.warnings` for site-wide problems: robots.txt blocking AI search crawlers, a
   missing sitemap or llms.txt.

Where to make the change:

- Plain HTML sites: edit the files listed in `files`.
- Generated sites: the built files get overwritten on the next build, so change the source. Look for the head or
  metadata setup: Next.js `metadata` / `generateMetadata` exports, Astro layout `<head>`, Nuxt `useHead` or
  `useSeoMeta`, SvelteKit `<svelte:head>`, Vite `index.html`, or the CMS's SEO fields.
- Snippets contain bracketed placeholders such as `[Page title, 10-70 characters]`. Write real text for the page;
  never ship the brackets, which shipcard fails on purpose.
- og:image must be an absolute `https://` URL to a 1200x630 PNG, JPEG or WebP that will exist after deploy. If the
  site has no social image, say so to the user; don't invent a URL.
- Don't unblock crawlers in robots.txt or remove `noindex` without checking with the user. Blocking can be deliberate
  (for example a staging site).

## 4. Rebuild and re-run until it passes

```bash
npx @otterolie/shipcard ./dist --offline --brief --fail-on fail
```

Stop when the exit code is 0 and `summary.minScore` is where the user wants it (90+ is a pass).

## 5. After deploying, check the live site

```bash
npx @otterolie/shipcard https://example.com/sitemap.xml --brief
```

Without `--offline` shipcard fetches the real images and the live robots.txt, sitemap and llms.txt.

Platforms cache previews: LinkedIn for about 7 days (refresh with Post Inspector), Facebook until re-scraped with
the Sharing Debugger. Tell the user when an old preview may still show.
