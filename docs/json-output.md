# JSON output

`shipcard <target> --json` prints the full report. `shipcard <target> --brief` prints a compact version made for
AI agents and scripts. Both go to stdout; nothing else is printed when either flag is set.

The same objects are available from the library as `toJsonReport(report)` and `toBriefReport(report)`.

## Which one to use

- **`--brief`** when an agent or script needs to fix things. Per page: the file, the score, every actionable issue
  with a fix hint, and the fixes with paste-ready snippets. Info-level notes, raw tags and per-platform previews are
  left out. It is roughly a tenth of the size of `--json` on a large site.
- **`--json`** when you need everything: raw tags, image probes, each scoring check, and the preview for every
  platform.

## Working through a report

1. Read `summary.verdict` for the result in one sentence, then `summary.score` and `summary.minScore`. With `--fail-on fail`, any page with status `fail` makes the run exit 1.
2. Work down `actions`. Each one is a single change, already grouped across pages and sorted by score gain. `files`
   lists the HTML files it applies to, and `snippet`, when present, is the tag to put in `<head>`.
3. For anything not covered by an action, read `pages[].issues`. Every issue has a stable `code`, a `message` with
   the specific values for that page, and a `hint` saying what to change. All codes are listed in
   [warning-codes.md](warning-codes.md).
4. Read `summary.searchAccess`. A score of 100 does not mean search engines and AI tools can read the site. If the status
   is `partial` or `blocked`, ask the site owner before changing it: blocking can be deliberate.
   Then check `discoverability` for site-wide problems such as robots.txt blocking AI search crawlers or a missing sitemap.
5. Re-run until the score is where you want it.

The files in `files` and `source` are the built HTML. If the site is generated (Next.js, Astro, Vite and so on),
make the change in the template or metadata config that produces that page, then rebuild.

Snippet placeholders are written in brackets, for example `[Page title, 10-70 characters]`. Replace them with
real text. shipcard fails the content-quality check if a bracketed placeholder is published.

## `--brief` example

```json
{
  "schemaVersion": "1",
  "tool": "shipcard",
  "version": "0.16.1",
  "createdAt": "2026-12-01T12:00:00.000Z",
  "target": {
    "type": "folder",
    "input": "./dist"
  },
  "summary": {
    "score": 45,
    "minScore": 45,
    "coverage": 100,
    "pagesScanned": 1,
    "passed": 0,
    "warnings": 0,
    "failed": 1,
    "searchAccess": {
      "status": "open",
      "message": "robots.txt and the page tags allow search and AI crawlers."
    },
    "verdict": "Your link will not share well, but search and AI crawlers are allowed."
  },
  "actions": [
    {
      "id": "fix-og-image-unreachable",
      "label": "Make the og:image URL return the image",
      "explain": "og:image not found at /home/me/site/dist/og.png. The tag is fine; the URL has to return the image with HTTP 200 to social crawlers.",
      "weight": 30,
      "pages": [
        "/index.html"
      ],
      "files": [
        "/home/me/site/dist/index.html"
      ]
    },
    {
      "id": "fix-og-description",
      "label": "Add og:description",
      "explain": "Shown directly below the title on social cards.",
      "weight": 10,
      "pages": [
        "/index.html"
      ],
      "files": [
        "/home/me/site/dist/index.html"
      ],
      "snippet": "<meta property=\"og:description\" content=\"[What this page offers, 50-200 characters]\">"
    },
    {
      "id": "fix-discovery-llms-txt-missing",
      "label": "Add /llms.txt guide for AI assistants",
      "explain": "No /llms.txt was found. Add /llms.txt with a # title, a > one-line summary, and ## sections listing key pages as [name](url) links.",
      "weight": 0,
      "pages": [],
      "files": [],
      "sourceFiles": [
        "public/llms.txt"
      ]
    }
  ],
  "pages": [
    {
      "path": "/index.html",
      "source": "/home/me/site/dist/index.html",
      "score": 45,
      "coverage": 100,
      "status": "fail",
      "issues": [
        {
          "severity": "error",
          "code": "og-image-not-found",
          "message": "og:image not found at /home/me/site/dist/og.png.",
          "hint": "Make the og:image URL return the image with HTTP 200 to social crawlers (check hotlink/WAF rules or path)."
        },
        {
          "severity": "warning",
          "code": "missing-og-description",
          "message": "og:description is missing.",
          "hint": "Add <meta property=\"og:description\" content=\"...\"> with a 50-200 character summary."
        },
        {
          "severity": "warning",
          "code": "missing-twitter-card",
          "message": "twitter:card is missing.",
          "hint": "Add <meta name=\"twitter:card\" content=\"summary_large_image\">."
        }
      ],
      "fixes": [
        {
          "id": "fix-og-image-unreachable",
          "label": "Make the og:image URL return the image",
          "weight": 30
        },
        {
          "id": "fix-og-description",
          "label": "Add og:description",
          "weight": 10,
          "snippet": "<meta property=\"og:description\" content=\"[What this page offers, 50-200 characters]\">"
        }
      ]
    }
  ],
  "discoverability": {
    "source": "/home/me/site/dist",
    "robotsTxt": {
      "found": true,
      "blocked": [],
      "sitemaps": [
        "https://example.com/sitemap.xml"
      ]
    },
    "llmsTxt": {
      "found": false
    },
    "sitemap": {
      "found": true,
      "location": "https://example.com/sitemap.xml"
    },
    "warnings": [
      {
        "severity": "info",
        "code": "llms-txt-missing",
        "message": "No /llms.txt was found.",
        "hint": "Add /llms.txt with a # title, a > one-line summary, and ## sections listing key pages as [name](url) links."
      }
    ]
  },
  "imageSpec": {
    "width": 1200,
    "height": 630,
    "aspectRatio": "1.91:1",
    "formats": ["png", "jpeg", "webp"],
    "maxBytes": 5242880,
    "whatsappMaxBytes": 614400
  }
}
```

## Fields

### Top level (both formats)

| Field | Meaning |
| --- | --- |
| `schemaVersion` | JSON contract version (currently `"1"`). |
| `tool`, `version` | Always `"shipcard"` and the version that produced the report. |
| `createdAt` | ISO timestamp. |
| `target` | `type` (`folder`, `file`, `url`, `urls`, `sitemap`, `stdin`) and the `input` as given. |
| `summary.score` | Mean page score, 0-100. |
| `summary.minScore` | The worst page's score. Use it in CI so one broken page is not hidden by the average. |
| `summary.coverage` | Share of the 100 points that could be checked, averaged over pages. Below 100 when image checks were skipped. |
| `summary.passed` / `warnings` / `failed` | Page counts by status (90+ pass, 70-89 warn, below 70 fail). |
| `summary.notScored` | Count of pages audited but left out of summary scores and counts (e.g. `noindex` pages). |
| `summary.verdict` | One sentence covering how the links share and who can read them. The wording may change; branch on the other fields. |
| `summary.searchAccess` | Whether search engines and AI tools may read the pages, from robots.txt and page tags: `status` (`open`, `partial`, `blocked`, or `unknown` when robots.txt could not be read) and a `message` with the reason. Not part of the score. Absent when it was not checked. |
| `summary.gold` | The level above 100 points: `earned`, and `missing` with the warning codes still to fix. Takes image alt text, a correct declared image size, structured data, a sitemap, and a robots.txt that lets search and AI crawlers in. Not part of the score. Absent below 100 points, or when something could not be checked. |
| `summary.sitemapUrls` | On sitemap audits, unique page URLs listed in the sitemap (a minimum when `summary.sitemapUrlsPartial` is `true`). |
| `actions` | Fixes grouped by fix id and label across pages and site/discoverability issues: `id`, `label`, `explain`, optional `how` (framework-specific asset creation steps), optional `snippet`, `weight`, `pages`, `files`, optional `sourceFiles`. |
| `framework` | Detected framework (`id`, `name`, `rootDir`, `metadataFiles`, `publicDir`, `hint`) for folder audits when recognized. |
| `imageSpec` | (`--brief` only, when an OG image is missing or invalid) Required dimensions (`1200x630`), aspect ratio, formats, byte limits, and suggested static folder. |
| `diff` | Present when `--compare <prev-report.json>` or `--baseline <file>` is passed: score deltas, `fixedIssues`, `newIssues`, `improvedPages`, `regressedPages`. |
| `baseline` | Present when `--baseline <file>` or `--update-baseline` is passed: `{ file, passed, reasons }` or `{ file, updated: true }`. |
| `siteWarnings` | Issues across pages, such as the same title on several pages. |
| `skipped` | Pages left out (`ignored`, `redirect`, or `not-html`). |
| `discoverability` | robots.txt, sitemap and llms.txt results plus their `warnings`. `robotsTxt.unreadable` is `true` when the server failed to answer for robots.txt. Absent for single files, stdin, and with `--no-discovery`. |

### `pages[]` in `--brief`

Pass `--failures-only` to omit passing pages from `pages[]` on large sites while keeping `summary` and `actions` complete.

| Field | Meaning |
| --- | --- |
| `path` | The page's logical path in the site, e.g. `/blog/post.html`. |
| `source` | The HTML file on disk, or the URL that was fetched. |
| `score`, `coverage`, `status` | 0-100, share of checks run (0-100), and `pass`/`warn`/`fail`. |
| `issues` | Errors and warnings with `code`, `severity`, `message`, `hint`, and `platform` for platform-specific ones. |
| `fixes` | `id`, `label`, `weight`, optional `snippet`, optional `how` (framework-specific creation steps). |
| `signals` | Per-page search/AI signals (`lang`, `robots`, `structuredData`), when discovery is enabled. |
| `sourceFiles` | Resolved repository source files to edit for this page when a framework is detected. |
| `notScored` | Set to `"noindex"` when the page is excluded from multi-page summary scores. |

### `pages[]` in `--json`

Everything in `--brief` except `issues`, plus `meta` (every tag that was read), `image` and `images` (image probes),
`checks` (each scoring check with its `weight` and `earned` points), `warnings` (including info), `platforms` (one
preview per platform with its own warnings), and `fixes` (with `explain` and `category`).

### Compact stdout with `--output <file>`

When `--output <file>` is passed alongside `--json` or `--brief`, the full report is written to `<file>` and stdout
receives a single compact JSON summary so large sites don't flood agent context:

```json
{"tool":"shipcard","version":"0.16.1","output":"shipcard.json","summary":{"score":86,"minScore":58,"coverage":100,"pagesScanned":3,"passed":2,"warnings":0,"failed":1}}
```

When `--baseline` or `--update-baseline` is also active, a `baseline` field is included on that summary object.

## Errors

When shipcard cannot run, it prints an error object instead of a report and exits 2:

```json
{
  "tool": "shipcard",
  "version": "0.16.1",
  "error": {
    "code": "target-not-found",
    "message": "Target not found: ./dsit",
    "hint": "Pass a URL, a folder (./dist), a .html file, or - for stdin."
  }
}
```

Error codes: `bad-args`, `bad-flag`, `bad-config`, `target-not-found`, `no-html-files`, `not-html`, `audit-failed`, `fix-failed`, `write-failed`,
`watch-failed`, `unexpected`.

## Exit codes

| Code | Meaning |
| --- | --- |
| `0` | The audit ran and passed any `--fail-below`, `--fail-on`, or `--baseline` gate. |
| `1` | A `--fail-below`, `--fail-on`, or `--baseline` gate failed (or `check-image` found errors). |
| `2` | shipcard could not run: bad arguments, bad config, missing target, or a write or audit error. |
