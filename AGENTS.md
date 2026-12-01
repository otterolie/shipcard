# Working on shipcard

shipcard is a CLI and library that audits a website's social preview tags (Open Graph, X/Twitter cards) and
whether search engines and AI tools can find it. It reads built HTML from a folder, a file, stdin, a URL or a
sitemap. It never runs a browser.

## Commands

```bash
npm install
npm test            # builds dist/ first (pretest), then runs vitest. The CLI tests use dist/cli/main.js.
npm run typecheck   # tsc over src/ and tests/, unused locals are errors
npm run build       # tsc -> dist/
npm run docs        # regenerate docs/warning-codes.md from src/codes.ts
node dist/cli/main.js ./some-site --offline   # try the CLI
```

Node 22 or newer. Runtime dependencies are `htmlparser2` and `image-size` only. Ask before adding another.

## Where things are

| Path | What it does |
| --- | --- |
| `src/index.ts` | Public API: `audit()` and every export. Anything not exported here is internal. |
| `src/types.ts` | Report types (`AuditReport`, `PageReport`, `Warning`, ...). This is the JSON contract. |
| `src/codes.ts` | Every warning code with its severity, meaning and fix. Warnings are created with `issue(code, message)`. |
| `src/limits.ts` | Thresholds the checks use (image size, aspect range, title and description lengths). |
| `src/audit/` | One auditor per target type (`html`, `folder`, `url`, `sitemap`), plus `report` and `summarize`. |
| `src/meta/` | HTML parsing (`extract.ts`, one pass), card text rules (`content.ts`), `twitter-card.ts`. |
| `src/image/` | Image probing: local files, live fetches, dimensions, caching. |
| `src/scoring/` | `checks.ts` holds the score checks as a registry; `score.ts` runs them. |
| `src/platforms/` | `rules.ts` describes each platform's preview as data; `preview.ts` applies the rules. |
| `src/fixes/` | `suggest.ts` turns failed checks into fixes with snippets; `apply.ts` splices them into HTML. |
| `src/discovery/` | robots.txt parser, crawler table, llms.txt and sitemap checks, page signals (meta robots, JSON-LD). |
| `src/frameworks/` | Framework detection (Next.js, Astro, Vite, Nuxt, SvelteKit, Remix, Hugo, 11ty) and source-file mapping. |
| `src/mcp/` | Zero-dependency stdio JSON-RPC 2.0 MCP server (`shipcard mcp`). |
| `src/render/` | Terminal output, HTML preview, and JSON/brief output for agents. |
| `src/cli/` | Argument parsing, subcommands (`mcp`, `init`, `explain`, `check-image`), exit codes, watch mode. |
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
or cites pages, so blocking it hides the site) or `"training"` (blocking it is a choice, reported as info).

**Change a threshold.** Edit `src/limits.ts`. Messages, fixes and checks read from there.

## Conventions

- ESM with `.js` import specifiers (`import { x } from "./y.js"`), as NodeNext requires.
- Messages name the specific values ("og:image is 800x400") and the `fix` in the code catalogue says what to change.
  Both are read by people and by AI agents acting on `--brief` output, so keep them literal and short.
- The CLI never calls `process.exit()` with output pending (piped output would be cut off). Return an exit code
  from `run()`.
- Exit codes: 0 ran fine, 1 a `--fail-below`/`--fail-on` gate failed, 2 shipcard could not run.
- Tests build their own temp sites with `makeTempDir` from `tests/helpers.ts` and call `afterEach(cleanupTempDirs)`.
  No network in tests; pass a `fetchImpl` stub where a fetch is needed.

## Releasing

Publishing is done by GitHub Actions (`.github/workflows/release.yml`) when a version tag is pushed:

1. Move the "Unreleased" notes in CHANGELOG.md under a `## x.y.z - YYYY-MM-DD` heading.
2. `npm version <patch|minor>` (updates package.json and the lockfile, commits, and tags `vx.y.z`).
3. `git push --follow-tags`.

The workflow checks the tag matches package.json, runs the typecheck and tests, publishes to npm with provenance,
and creates a GitHub release from that version's CHANGELOG section. It uses npm trusted publishing (GitHub's
OIDC identity), so no npm token is stored; the trusted publisher is set on npmjs.com under the package settings.

ROADMAP.md lists what comes next.
