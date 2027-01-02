# shipcard

[![npm version](https://img.shields.io/npm/v/@otterolie/shipcard)](https://www.npmjs.com/package/@otterolie/shipcard)
[![npm downloads](https://img.shields.io/npm/dw/@otterolie/shipcard)](https://www.npmjs.com/package/@otterolie/shipcard)
[![live web scanner](https://img.shields.io/badge/live%20scanner-shipcard.blendlines.com-0b4635)](https://shipcard.blendlines.com/)
[![license](https://img.shields.io/npm/l/@otterolie/shipcard)](https://github.com/otterolie/shipcard/blob/main/LICENSE)
[![mcptry](https://mcptry.com/badge/io.github.otterolie/shipcard)](https://mcptry.com/servers/io.github.otterolie/shipcard)

**Check how your links will look when shared, and whether search engines and AI assistants can read your site, before you deploy.**

```bash
npx @otterolie/shipcard ./dist --offline
```

shipcard reads your built HTML, opens the real `og:image` files, and shows the link card you would get on 11 platforms, including LinkedIn, X, Slack and WhatsApp. For each problem it prints the fix. It needs Node 22 or newer, runs no browser and uploads nothing.

To check a site that is already live without installing anything, use [shipcard.blendlines.com](https://shipcard.blendlines.com/).

![shipcard --preview showing link cards across platforms](https://otterolie.github.io/shipcard/shipcard-preview.png)

## What you get

```text
$ npx @otterolie/shipcard ./dist --offline

1 of 3 pages will not share well, and robots.txt blocks ChatGPT from every page.

Pages: 3 (2 pass, 0 warn, 1 fail)
Link preview: 84/100 (min 53) (Warn)
Search and AI: Partly blocked

/blog/launch.html
Issues:
  • og:title is missing.
  • The title "Vite App" looks like template text.
  • og:image is relative ("/blog/cover.png"). Use an absolute https:// URL.
  • og:image is 800x400. Recommended: 1200x630.
Fixes (53 → 100, +47):
  +10  Resize og:image to at least 1200x630    Meta, LinkedIn, and X expect 1200x630
  +10  Use an absolute URL for og:image        <meta property="og:image" content="...
   +7  Add og:title                            <meta property="og:title" content="...
```

This output is shortened. There are two results:

- **Link preview** is a score out of 100 for the link cards: 90 passes, below 70 fails. At 100, shipcard also says what is left for **Gold**: alt text, structured data, a sitemap and an open `robots.txt`.
- **Search and AI** says whether crawlers such as Googlebot, ChatGPT and Claude may read the page. Blocking them can be deliberate, so it never changes the score.

## Common commands

```bash
# Save the cards for every platform as an HTML page
npx @otterolie/shipcard ./dist --offline --preview

# Check a page or a whole live site
npx @otterolie/shipcard https://example.com
npx @otterolie/shipcard https://example.com https://example.com/pricing
npx @otterolie/shipcard https://example.com/sitemap.xml

# See the page as a crawler does, to find firewall blocks
npx @otterolie/shipcard https://example.com --as linkedin

# Create a 1200x630 og:image, shrink an oversized one, or create an llms.txt
npx @otterolie/shipcard og-image --title "My Site" --site example.com
npx @otterolie/shipcard shrink ./public/og.png
npx @otterolie/shipcard llms init ./dist --site-url https://example.com

# Show the tag fixes for static HTML (drop --dry-run to write them)
npx @otterolie/shipcard fix ./dist --dry-run
```

If you leave out the folder, shipcard looks for `dist/`, `out/`, `build/` and other common output folders.

## On every pull request

The [GitHub Action](https://github.com/otterolie/shipcard-action) comments on the pull request with the score and the card previews. Add it after your build step, or run `npx @otterolie/shipcard init --ci` to create the workflow.

```yaml
- uses: otterolie/shipcard-action@v1
  with:
    target: ./dist
    fail-on: fail
```

In any other CI, `--fail-on fail` exits with code 1 when a page fails. An existing site can use `--baseline` to fail only on new problems.

## With a coding agent

shipcard has an MCP server and an agent skill. They point the agent at the source template to edit instead of the file in `dist/`. This sets up both:

```bash
npx @otterolie/shipcard init --all
```

As a Claude Code plugin:

```bash
claude plugin marketplace add otterolie/shipcard
claude plugin install shipcard@shipcard
```

As a Gemini CLI extension:

```bash
gemini extensions install https://github.com/otterolie/shipcard
```

For any other MCP client:

```json
{
  "mcpServers": {
    "shipcard": { "command": "npx", "args": ["-y", "@otterolie/shipcard", "mcp"] }
  }
}
```

To check live links without installing anything, add `https://shipcard.blendlines.com/mcp` to your AI app as a remote MCP server or custom connector. It has `audit_url` and `explain_code`, and cannot see your files.

## In an Astro, Vite or Next.js build

Install it with `npm i -D @otterolie/shipcard`, then check every build:

```js
// astro.config.mjs
import shipcard from "@otterolie/shipcard/astro";

export default {
  site: "https://acme.dev",
  integrations: [shipcard({ failOn: "fail" })],
};
```

For Vite, import `@otterolie/shipcard/vite` and add `shipcard({ failOn: "fail", siteUrl: "https://acme.dev" })` to `plugins`.

For Next.js (works with Turbopack and Webpack), add a `postbuild` script to `package.json`:

```json
"postbuild": "node -e \"import('@otterolie/shipcard/next').then(m => m.auditNextBuild({ failOn: 'fail' }))\""
```

## More

- [Reference](https://github.com/otterolie/shipcard/blob/main/docs/reference.md): every check, flag, config option and library function
- [Warning codes](https://otterolie.github.io/shipcard/codes/) and how to fix each one
- [JSON output](https://github.com/otterolie/shipcard/blob/main/docs/json-output.md) for scripts and agents
- [Changelog](https://github.com/otterolie/shipcard/blob/main/CHANGELOG.md), [roadmap](https://github.com/otterolie/shipcard/blob/main/ROADMAP.md) and [notes for contributors](https://github.com/otterolie/shipcard/blob/main/AGENTS.md)

[![shipcard MCP server](https://glama.ai/mcp/servers/otterolie/shipcard/badges/card.svg)](https://glama.ai/mcp/servers/otterolie/shipcard)

MIT license
