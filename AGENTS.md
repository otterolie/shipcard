# Working on shipcard

shipcard is a CLI and library that audits a website's social preview tags (Open Graph, X/Twitter cards) and
whether search engines and AI tools can find it. It reads built HTML from a folder, a file, stdin, a URL or a
sitemap. It never runs a browser.

## Commands

```bash
npm install
npm test            # builds dist/ first (pretest), then runs vitest. The CLI tests use dist/cli/main.js.
npm run typecheck   # tsc over src/ and tests/ (strict, unused locals/params, verbatimModuleSyntax)
npm run build       # tsc -> dist/
npm run dev         # tsc --watch -> dist/
npm run docs        # regenerate docs/warning-codes.md and sync schema/config.schema.json from src/codes.ts
npm run smoke       # pack the package and run it through npx in an empty folder, as users do (CI runs this)
npm run bench       # benchmark 1,000 offline pages (CI enforces BENCH_MAX_MS=1000)
npm run media       # retake docs/og.png and docs/shipcard-preview.png (needs Chrome; run after changing --preview)
node dist/cli/main.js ./some-site --offline   # try the CLI
```

Node 22 or newer. Runtime dependencies are `htmlparser2` and `image-size`, plus the optional `@resvg/resvg-js` that `og-image` needs.
Ask before adding another. `npx` runs have no project to install anything in, so a command must bring what it needs or say how to get it.

## Where things are

| Path | What it does |
| --- | --- |
| `src/index.ts` | Pure public barrel: re-exports `audit()` and the library API. Anything not exported here is internal. |
| `src/types.ts` | Report types (`AuditReport`, `PageReport`, `Warning`, ...), `PLATFORMS`, and `OUTPUT_FORMATS`. |
| `src/codes.ts` | Every warning code with its severity, meaning and fix, plus `issue()` and `lookupCode()`. |
| `src/limits.ts` | Thresholds the checks use (image sizes, aspect ratios, text lengths, timeouts, score cutoffs). |
| `src/audit/` | `index.ts` (`audit()`), per-target auditors (`html`, `folder`, `url`, `sitemap`), `report`, `summarize`, `gold`, `link-checker`, `verdict` (search and AI access, and the one-sentence result), `compare` (diffs and baselines). |
| `src/config/` | `load.ts` — reads and validates `shipcard.config.json` and `package.json#shipcard`. |
| `src/meta/` | HTML parsing (`extract.ts`, one pass), card text rules (`content.ts`), `twitter-card.ts`. |
| `src/image/` | Image probing: local files, HTTP `Range` live fetches, dimensions, caching, `assessImage()`. |
| `src/scoring/` | `checks.ts` holds the score checks as a registry; `score.ts` runs them. |
| `src/platforms/` | `rules.ts` describes each platform's preview as data; `preview.ts` applies the rules. |
| `src/fixes/` | `suggest.ts` turns failed checks into fixes with snippets; `apply.ts` splices them into HTML; `run.ts` powers `shipcard fix`. |
| `src/discovery/` | robots.txt parser, crawler table, llms.txt and sitemap checks, page signals (meta robots, JSON-LD). |
| `src/frameworks/` | Framework detection (Next.js, Astro, Vite, Nuxt, SvelteKit, Remix, Hugo, 11ty), `ogImageHint()`, and source-file mapping. |
| `src/mcp/` | Zero-dependency stdio JSON-RPC 2.0 MCP server (`shipcard mcp`). |
| `src/render/` | Terminal output, HTML preview, JSON/brief output for agents, and CI formats (`ci.ts`: SARIF, GitHub annotations, PR Markdown). |
| `src/cli/` | Entrypoint (`main.ts`), arg parsing (`args.ts`), execution (`run.ts`), watch loop (`watch.ts`), subcommands (`commands.ts`, `init.ts`), exit/error I/O (`io.ts`). |
| `docs/reference.md` | Checks, flags, config, CI and library reference. The README covers first use only; add new flags here. |
| `schema/` | Published JSON Schemas (`config.schema.json`, `brief.schema.json`, `report.schema.json`). |
| `scripts/` | `build-docs.mjs` (docs + schema enum sync), `build-site.mjs` (static docs site), `bench.mjs` (1,000-page benchmark), `sync-version.mjs` (manifest sync), `build-media.mjs` (docs images). |
| `tests/` | One file per feature. Shared fixtures are in `tests/helpers.ts`. |

## Common changes

**Add a warning.** Add the code to `CODES` in `src/codes.ts` with a severity, an `about` and a `fix`. Emit it with
`issue("your-code", "message with the specific values")`. Run `npm run docs`. Tests fail if the docs are stale or
a catalogued code is never emitted.

**Add a score check.** Write a `CheckDefinition` in `src/scoring/checks.ts` and list it in `CHECKS`. Take its points
from other checks so the weights still add up to 100 (a test enforces this). If it can fail, add a case for its
id in `checkToFix` in `src/fixes/suggest.ts` so users get a fix. Changing weights changes everyone's scores, so
note it in CHANGELOG.md.

**Add a platform.** Add the name to `Platform` in `src/types.ts` and an entry to `RULES` in
`src/platforms/rules.ts`: which tags it reads, text limits, image sizes, layout, and extra warnings.

**Add an AI or search crawler.** Add it to `CRAWLERS` in `src/discovery/crawlers.ts` with `purpose: "search"` (shows
or cites pages, so blocking it hides the site) or `"training"` (blocking it is a choice, reported as info). `product` is the name used in the verdict.

**Change a threshold.** Edit `src/limits.ts`. Messages, fixes and checks read from there.

## Conventions

- ESM with `.js` import specifiers (`import { x } from "./y.js"`), as NodeNext requires.
- Messages name the specific values ("og:image is 800x400") and the `fix` in the code catalogue says what to change.
  Both are read by people and by AI agents acting on `--brief` output, so keep them literal and short.
- The CLI never calls `process.exit()` with output pending (piped output would be cut off). Return an exit code
  from `run()`.
- Exit codes: 0 ran fine, 1 a `--fail-below`, `--fail-on`, or `--baseline` gate failed (or `check-image` found errors, or `shrink` missed its limit), 2 shipcard could not run.
- Tests build their own temp sites with `makeTempDir` from `tests/helpers.ts` and call `afterEach(cleanupTempDirs)`.
  No network in tests; pass a `fetchImpl` stub where a fetch is needed.

## Releasing

Publishing is done by GitHub Actions (`.github/workflows/release.yml`) when a version tag is pushed:

1. Move the "Unreleased" notes in `CHANGELOG.md` under a `## x.y.z - YYYY-MM-DD` heading and run `npm run docs` if `src/codes.ts` changed.
2. `npm version <patch|minor>` — updates `package.json` and `package-lock.json`, runs `scripts/sync-version.mjs` to sync `server.json`, `.claude-plugin/`, `.cursor-plugin/plugin.json`, and `gemini-extension.json`, commits, and tags `vx.y.z`.
3. `git push origin main --follow-tags`.

The workflow verifies the tag, every manifest version, and non-empty `CHANGELOG.md` notes, runs typecheck and tests,
publishes to npm with provenance, publishes `server.json` to the Official MCP Registry via GitHub OIDC, and creates
the GitHub release. No npm token is stored; the trusted publisher is configured on npmjs.com under package settings.

ROADMAP.md lists what comes next.
