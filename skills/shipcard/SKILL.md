---
name: shipcard
description: Check and fix how links to a website look when shared (Open Graph, X/Twitter cards, og:image) and whether search engines and AI assistants can read it (robots.txt, sitemap, llms.txt, JSON-LD), with the shipcard CLI or MCP server. Use when a link shows no image, a cropped image or the wrong title in WhatsApp, Slack, iMessage, LinkedIn, Facebook, Discord or X, when asked to check a live URL's link preview, before launching or deploying a site, when adding og:image or meta tags, or when a site should show up in ChatGPT, Claude, Perplexity or Google answers.
---

# Fixing link previews and search access with shipcard

Run shipcard before guessing. It reads the HTML that link checkers get, says what is wrong on each page, and names the
source files to edit.

If the `shipcard` MCP tools are connected, use them: `audit_url` for a URL, `audit_site` for a build folder. Otherwise use
the commands below. Both return the same `actions`, `pages` and `summary`.

## 1. Run the check that fits

**A live link, and no project to edit.** Check it, explain the result in plain words, and stop there:

```bash
npx -y @otterolie/shipcard https://example.com/page --brief
npx -y @otterolie/shipcard https://example.com https://example.com/pricing --brief   # several pages, one report
```

**A project that builds to HTML** (Astro, Vite, Hugo, 11ty, `nuxt generate`, prerendered Next.js). Build it first, then run
this from the project root. shipcard finds the build folder itself:

```bash
npx -y @otterolie/shipcard . --offline --brief --failures-only --output shipcard.json
```

**A project that renders on a server** (dynamic Next.js, SvelteKit, Remix). Start it, then run:

```bash
npx -y @otterolie/shipcard http://localhost:3000 --site-url https://example.com --brief --output shipcard.json
```

With `--output`, only a one-line summary is printed. **Read `shipcard.json` for the `actions`.** Exit code `2` means
shipcard could not run: read `error.message` and `error.hint`.

## 2. Fix the source

1. Work down `actions` in order. The ones that raise the score most come first.
2. Edit the files in `sourceFiles`, never `files` inside `dist/`, `out/` or `build/`, which the next build overwrites. If
   there are no `sourceFiles`, find the template that writes `<head>`.
3. Replace every `[bracketed placeholder]` in a snippet with real copy and the real `https://` domain. If you don't know
   the domain, ask.
4. No share image? Run `npx -y @otterolie/shipcard og-image` (MCP: `generate_og_image`), look at the picture it makes,
   then add the tags it returns. Check an image you made another way with `check-image <file>` (MCP: `check_image`).
5. Read `summary.searchAccess` and `discoverability.warnings` even when the score is 100, because the score only covers
   link previews.

To look up a code, run `npx -y @otterolie/shipcard explain <code>` (MCP: `explain_code`).

Codes that need a different fix from the obvious one:

- `spa-client-only-shell`: link checkers don't run JavaScript, so React Helmet or `document.title` won't help. Put the tags
  in static HTML or render them on the server.
- `tags-only-for-some-apps`: the site sends its tags only to apps it recognises. Send them to every visitor.
- `llms-txt-missing`: `npx -y @otterolie/shipcard llms init` writes one from the built site (MCP: `generate_llms_txt`).
- `sitemap-*`: fix whatever generates the sitemap, not the built XML.

**Ask the user before changing `robots.txt` or removing `noindex`.** Blocking is often deliberate.

## 3. Check the fix

Rebuild, then compare with the first report:

```bash
npx -y @otterolie/shipcard . --offline --brief --failures-only --compare shipcard.json --fail-on fail
```

You are done when it exits `0`, `summary.minScore` is 90 or more, and `diff.newIssues` is empty. `og-image-offline` there
means the share image isn't in the build, so it wasn't checked even if the score is 100: put it in the public folder. For a server-rendered
project, repeat the localhost command with `--compare shipcard.json --fail-on fail` instead of `--output`. Then delete
`shipcard.json`, unless the user wants to keep it.

`--offline` doesn't test the live images. After the user deploys, check the real site:

```bash
npx -y @otterolie/shipcard https://example.com/sitemap.xml --brief --failures-only
```

Apps keep old previews. LinkedIn can show one for about 7 days; its Post Inspector refreshes it. Facebook refreshes in
the Sharing Debugger.

## Large or older sites

- `--baseline shipcard-baseline.json` fails only on new problems. Create the file with `--update-baseline`.
- `npx -y @otterolie/shipcard init --config --ci` adds a settings file and a GitHub workflow.
- `npx -y @otterolie/shipcard fix ./site --dry-run` previews safe tag fixes for plain HTML files with no build step.
- In MCP results, `truncated` names lists that were cut. Fix what is shown, then check again.
