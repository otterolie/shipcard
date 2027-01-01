import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import type { FrameworkId, FrameworkInfo } from "../types.js";
import { isHttpUrl, normalizeSiteOrigin } from "../util/url.js";

// Recognises common web frameworks around a build folder and maps built HTML
// routes back to the source files that own <head> tags, so people and agents
// don't edit generated files in dist/ or out/.

type FrameworkRule = {
  id: FrameworkId;
  name: string;
  configFiles: string[];
  /** Match via `match()` even when none of `configFiles` is present. */
  configOptional?: boolean;
  /** Dependencies that identify the framework in projects that have no config file. */
  packages?: string[];
  defaultBuildDir: string;
  publicDirs: string[];
  layoutCandidates: string[];
  hint: string;
  /** Optional extra check to distinguish variants (e.g. Next.js App vs Pages Router). */
  match?: (rootDir: string, pkgDeps: Set<string>) => boolean;
};

const NEXT_CONFIG_FILES = ["next.config.ts", "next.config.mjs", "next.config.js", "next.config.cjs"];

const FRAMEWORK_RULES: readonly FrameworkRule[] = [
  {
    id: "nextjs-app",
    name: "Next.js (App Router)",
    configFiles: NEXT_CONFIG_FILES,
    packages: ["next"],
    defaultBuildDir: "./out",
    publicDirs: ["public"],
    layoutCandidates: [
      "app/layout.tsx",
      "app/layout.jsx",
      "app/layout.js",
      "src/app/layout.tsx",
      "src/app/layout.jsx",
      "src/app/layout.js",
    ],
    hint: "Export `metadata` (with `metadataBase`, `openGraph`, `twitter`) or `generateMetadata()` in layout.tsx / page.tsx; put robots.ts, sitemap.ts, or opengraph-image.tsx in app/.",
    match: (rootDir) => existsDir(rootDir, "app") || existsDir(rootDir, "src/app"),
  },
  {
    id: "nextjs-pages",
    name: "Next.js (Pages Router)",
    configFiles: NEXT_CONFIG_FILES,
    packages: ["next"],
    defaultBuildDir: "./out",
    publicDirs: ["public"],
    layoutCandidates: [
      "pages/_app.tsx",
      "pages/_app.jsx",
      "pages/_document.tsx",
      "src/pages/_app.tsx",
      "src/pages/_document.tsx",
    ],
    hint: "Set <Head> from `next/head` inside each page or shared SEO component; place static og images, robots.txt, and llms.txt in public/.",
  },
  {
    id: "astro",
    name: "Astro",
    configFiles: ["astro.config.mjs", "astro.config.ts", "astro.config.js", "astro.config.cjs"],
    packages: ["astro"],
    defaultBuildDir: "./dist",
    publicDirs: ["public"],
    layoutCandidates: [
      "src/layouts/Layout.astro",
      "src/layouts/BaseLayout.astro",
      "src/layouts/MainLayout.astro",
      "src/components/BaseHead.astro",
      "src/components/Head.astro",
    ],
    hint: "Set `site` in astro.config.* and render og:* / twitter:* tags in your shared Astro layout <head>; place static assets, robots.txt, and llms.txt in public/.",
  },
  {
    id: "nuxt",
    name: "Nuxt",
    configFiles: ["nuxt.config.ts", "nuxt.config.js", "nuxt.config.mjs"],
    packages: ["nuxt"],
    defaultBuildDir: "./.output/public",
    publicDirs: ["public"],
    layoutCandidates: ["app.vue", "app/app.vue", "nuxt.config.ts", "nuxt.config.js"],
    hint: "Use `useSeoMeta()` / `useHead()` in pages or `app.head` in nuxt.config.*; place static assets, robots.txt, and llms.txt in public/.",
  },
  {
    id: "sveltekit",
    name: "SvelteKit",
    configFiles: ["svelte.config.js", "svelte.config.ts", "svelte.config.mjs"],
    packages: ["@sveltejs/kit"],
    defaultBuildDir: "./build",
    publicDirs: ["static"],
    layoutCandidates: [
      "src/app.html",
      "src/routes/+layout.svelte",
      "src/routes/+page.svelte",
    ],
    hint: "Add `<svelte:head>` in +layout.svelte or per-route +page.svelte; place static assets, robots.txt, and llms.txt in static/.",
  },
  {
    id: "remix",
    name: "Remix / React Router",
    configFiles: ["remix.config.js", "remix.config.mjs", "react-router.config.ts", "react-router.config.js"],
    configOptional: true,
    defaultBuildDir: "./build/client",
    publicDirs: ["public"],
    layoutCandidates: ["app/root.tsx", "app/root.jsx", "src/root.tsx"],
    hint: "Export `meta` from app/root.tsx and individual route modules; place static assets, robots.txt, and llms.txt in public/.",
    match: (rootDir, pkgDeps) =>
      existsAny(rootDir, ["remix.config.js", "remix.config.mjs", "react-router.config.ts", "react-router.config.js"]) ||
      pkgDeps.has("@remix-run/react") ||
      pkgDeps.has("@react-router/dev"),
  },
  {
    id: "hugo",
    name: "Hugo",
    configFiles: ["hugo.toml", "hugo.yaml", "hugo.json", "config.toml", "config.yaml"],
    defaultBuildDir: "./public",
    publicDirs: ["static"],
    layoutCandidates: [
      "layouts/_default/baseof.html",
      "layouts/partials/head.html",
      "layouts/partials/meta.html",
    ],
    hint: "Set `baseURL` in hugo.toml and add og:* / twitter:* tags in layouts/partials/head.html or baseof.html; static files go in static/.",
    match: (rootDir) => existsDir(rootDir, "layouts") || existsDir(rootDir, "content") || existsAny(rootDir, ["hugo.toml", "hugo.yaml", "hugo.json"]),
  },
  {
    id: "eleventy",
    name: "Eleventy (11ty)",
    configFiles: [".eleventy.js", "eleventy.config.js", "eleventy.config.mjs", "eleventy.config.cjs"],
    packages: ["@11ty/eleventy"],
    defaultBuildDir: "./_site",
    publicDirs: ["public", "static"],
    layoutCandidates: [
      "_includes/base.njk",
      "_includes/layout.njk",
      "src/_includes/base.njk",
      "src/_includes/layout.njk",
    ],
    hint: "Add og:* / twitter:* tags to your base Nunjucks/Liquid layout in _includes/ using page frontmatter.",
  },
  {
    id: "vite",
    name: "Vite",
    configFiles: ["vite.config.ts", "vite.config.js", "vite.config.mjs", "vite.config.cjs"],
    packages: ["vite"],
    defaultBuildDir: "./dist",
    publicDirs: ["public"],
    layoutCandidates: ["index.html", "src/index.html"],
    hint: "Add static og:* / twitter:* tags directly in index.html (social crawlers do not run client JS); place og images, robots.txt, and llms.txt in public/.",
  },
];

/** Default build output directory for a detected framework. */
export function defaultBuildDirForFramework(framework: FrameworkInfo | undefined): string {
  if (!framework) return "./dist";
  return FRAMEWORK_RULES.find((r) => r.id === framework.id)?.defaultBuildDir ?? "./dist";
}

/** Source file path in the repo where a discoverability fix (robots/sitemap/llms) belongs. */
export function discoveryTargetFile(code: string, framework: FrameworkInfo | undefined): string {
  const pub = framework?.publicDir ?? "public";
  const nextAppDir =
    framework?.id === "nextjs-app"
      ? framework.metadataFiles.some((f) => f.startsWith("src/app/")) ||
        existsDir(framework.rootDir, "src/app")
        ? "src/app"
        : "app"
      : "app";
  if (code.startsWith("robots-")) {
    return framework?.id === "nextjs-app" ? `${nextAppDir}/robots.ts` : `${pub}/robots.txt`;
  }
  if (code.startsWith("sitemap-")) {
    return framework?.id === "nextjs-app" ? `${nextAppDir}/sitemap.ts` : `${pub}/sitemap.xml`;
  }
  return `${pub}/llms.txt`;
}

/**
 * Inspect `targetDir` (and up to two parent folders, e.g. when auditing `./dist`
 * or `./.output/public`) to identify the project's framework and metadata source files.
 */
export async function detectFramework(targetDir: string): Promise<FrameworkInfo | undefined> {
  const absTarget = path.resolve(targetDir);
  const candidates = candidateRoots(absTarget);

  for (const rootDir of candidates) {
    const pkgDeps = await readPkgDeps(rootDir);
    // A config file is the stronger signal, so dependencies only count when no rule matches by config.
    const rule =
      FRAMEWORK_RULES.find(
        (r) => (r.configOptional || existsAny(rootDir, r.configFiles)) && (r.match?.(rootDir, pkgDeps) ?? true),
      ) ?? FRAMEWORK_RULES.find((r) => matchesByPackage(r, rootDir, pkgDeps));
    if (!rule) continue;

    return {
      id: rule.id,
      name: rule.name,
      rootDir,
      metadataFiles: collectMetadataFiles(rootDir, rule),
      publicDir: findPublicDir(rootDir, rule.publicDirs),
      hint: rule.hint,
    };
  }

  return undefined;
}

/** True when `rootDir` itself has a Next.js config file or lists `next` in package.json. */
export async function isNextProject(rootDir: string): Promise<boolean> {
  return existsAny(rootDir, NEXT_CONFIG_FILES) || (await readPkgDeps(rootDir)).has("next");
}

/** Frameworks run without a config file, so fall back to package.json plus a source file that owns <head>. */
function matchesByPackage(rule: FrameworkRule, rootDir: string, pkgDeps: Set<string>): boolean {
  if (!rule.packages?.some((name) => pkgDeps.has(name))) return false;
  // Libraries often list a framework only for tests or demos; an app has its pages here too.
  const pageSources = rule.id === "nextjs-pages" ? ["pages", "src/pages"] : rule.id === "astro" ? ["src/pages"] : [];
  if (pageSources.length > 0) return pageSources.some((dir) => existsDir(rootDir, dir));
  if (rule.id === "vite") return existsAny(rootDir, rule.layoutCandidates);
  return rule.match?.(rootDir, pkgDeps) ?? true;
}

/**
 * Framework-specific instructions for creating and wiring a 1200x630 og:image,
 * so people and agents know how to produce the file instead of only pasting a tag.
 */
export function ogImageHint(framework: FrameworkInfo): string {
  const pub = framework.publicDir ?? "public";
  switch (framework.id) {
    case "nextjs-app": {
      const appDir = framework.metadataFiles.some((f) => f.startsWith("src/app/")) ? "src/app" : "app";
      return `In Next.js App Router, add a static 1200x630 ${appDir}/opengraph-image.png or generate one dynamically with ${appDir}/opengraph-image.tsx (using ImageResponse from "next/og"), and set metadataBase in ${appDir}/layout.tsx.`;
    }
    case "nextjs-pages":
      return `In Next.js Pages Router, save a 1200x630 PNG/JPEG at ${pub}/og.png (or generate one via an API route with @vercel/og) and reference its absolute https:// URL in next/head.`;
    case "astro":
      return `In Astro, save a 1200x630 PNG/JPEG at ${pub}/og.png, set site in astro.config.*, and render og:image in your layout with new URL("/og.png", Astro.site).`;
    case "nuxt":
      return `In Nuxt, install the nuxt-og-image module for dynamic cards or save a 1200x630 PNG/JPEG at ${pub}/og.png and pass its absolute https:// URL to useSeoMeta({ ogImage }).`;
    case "sveltekit":
      return `In SvelteKit, save a 1200x630 PNG/JPEG at ${pub}/og.png and set <meta property="og:image" content="https://.../og.png"> inside <svelte:head> in +layout.svelte or +page.svelte.`;
    case "remix":
      return `In Remix / React Router, save a 1200x630 PNG/JPEG at ${pub}/og.png and return { property: "og:image", content: "https://.../og.png" } from your route meta() export.`;
    case "hugo":
      return `In Hugo, save a 1200x630 PNG/JPEG in ${pub}/og.png (or in a page bundle) and list it in front matter under images: ["/og.png"] or under [params] images in hugo.toml.`;
    case "eleventy":
      return `In Eleventy, save a 1200x630 PNG/JPEG in ${pub}/og.png (copied via addPassthroughCopy) and reference its absolute https:// URL in your base _includes/ layout.`;
    case "vite":
      return `In Vite, save a 1200x630 PNG/JPEG at ${pub}/og.png and add the absolute https:// URL directly in index.html (social crawlers do not execute client-side JS).`;
  }
}

/**
 * Map a built logical page path (e.g. "/blog/launch.html" or "/pricing") to
 * actual source files in the repository, falling back to shared layout/head files.
 */
export function sourceFilesForPage(framework: FrameworkInfo, pagePath: string): string[] {
  const root = framework.rootDir;
  const clean = normalizeLogicalRoute(pagePath);
  const segments = clean === "/" ? [] : clean.slice(1).split("/");
  const matches: string[] = [];

  const addIfExists = (rel: string) => {
    if (matches.includes(rel)) return;
    try {
      if (fs.statSync(path.join(root, rel)).isFile()) matches.push(rel);
    } catch {
      // missing
    }
  };

  if (framework.id === "nextjs-app") {
    for (const base of ["app", "src/app"]) {
      if (!existsDir(root, base)) continue;
      for (const ext of ["tsx", "jsx", "ts", "js"]) {
        addIfExists(path.posix.join(base, ...segments, `page.${ext}`));
      }
      // Check dynamic route segment like app/blog/[slug]/page.tsx
      if (segments.length >= 1) {
        const parentDir = path.join(root, base, ...segments.slice(0, -1));
        for (const dyn of findDynamicSubdirs(parentDir)) {
          for (const ext of ["tsx", "jsx", "ts", "js"]) {
            addIfExists(path.posix.join(base, ...segments.slice(0, -1), dyn, `page.${ext}`));
          }
        }
      }
    }
  } else if (framework.id === "nextjs-pages") {
    for (const base of ["pages", "src/pages"]) {
      if (!existsDir(root, base)) continue;
      const routeFile = segments.length === 0 ? "index" : segments.join("/");
      for (const ext of ["tsx", "jsx", "ts", "js"]) {
        addIfExists(path.posix.join(base, `${routeFile}.${ext}`));
        if (segments.length > 0) addIfExists(path.posix.join(base, routeFile, `index.${ext}`));
      }
    }
  } else if (framework.id === "astro") {
    const routeFile = segments.length === 0 ? "index" : segments.join("/");
    for (const ext of ["astro", "mdx", "md"]) {
      addIfExists(path.posix.join("src/pages", `${routeFile}.${ext}`));
      if (segments.length > 0) addIfExists(path.posix.join("src/pages", routeFile, `index.${ext}`));
    }
    if (segments.length >= 1) {
      const parentDir = path.join(root, "src/pages", ...segments.slice(0, -1));
      for (const dyn of findDynamicFiles(parentDir, [".astro", ".mdx", ".md"])) {
        addIfExists(path.posix.join("src/pages", ...segments.slice(0, -1), dyn));
      }
    }
  } else if (framework.id === "sveltekit") {
    for (const file of ["+page.svelte", "+page.ts", "+page.server.ts"]) {
      addIfExists(path.posix.join("src/routes", ...segments, file));
    }
  } else if (framework.id === "nuxt") {
    const routeFile = segments.length === 0 ? "index" : segments.join("/");
    for (const base of ["pages", "app/pages"]) {
      addIfExists(path.posix.join(base, `${routeFile}.vue`));
      if (segments.length > 0) addIfExists(path.posix.join(base, routeFile, "index.vue"));
    }
  } else if (framework.id === "vite") {
    addIfExists("index.html");
  }

  for (const layout of framework.metadataFiles) {
    if (!matches.includes(layout)) matches.push(layout);
  }
  return matches.slice(0, 5);
}

/**
 * Best-effort production URL inference from project config files (package.json#homepage,
 * CNAME, astro.config.*, hugo.toml) when no explicit --site-url was passed.
 */
export async function inferSiteUrlFromProject(targetDir: string): Promise<string | null> {
  for (const rootDir of candidateRoots(path.resolve(targetDir))) {
    // 1. CNAME (GitHub Pages / Cloudflare)
    for (const cname of ["CNAME", "public/CNAME", "static/CNAME"]) {
      const text = await fsp.readFile(path.join(rootDir, cname), "utf8").catch(() => null);
      const first = text?.split(/\r?\n/)[0]?.trim();
      if (first && /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(first)) {
        return normalizeSiteOrigin(first);
      }
    }

    // 2. astro.config.* site: 'https://...'
    for (const cfg of ["astro.config.mjs", "astro.config.ts", "astro.config.js"]) {
      const text = await fsp.readFile(path.join(rootDir, cfg), "utf8").catch(() => null);
      const cleaned = text?.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
      const match = cleaned?.match(/\bsite\s*:\s*['"`](https?:\/\/[^'"`]+)['"`]/);
      if (match) {
        const origin = normalizeSiteOrigin(match[1]);
        if (origin) return origin;
      }
    }

    // 3. hugo.toml / config.toml baseURL = 'https://...'
    for (const cfg of ["hugo.toml", "config.toml"]) {
      const text = await fsp.readFile(path.join(rootDir, cfg), "utf8").catch(() => null);
      const cleaned = text?.replace(/^\s*#.*$/gm, "");
      const match = cleaned?.match(/\bbaseURL\s*=\s*['"](https?:\/\/[^'"]+)['"]/i);
      if (match) {
        const origin = normalizeSiteOrigin(match[1]);
        if (origin) return origin;
      }
    }

    // 4. package.json homepage (skip github.com repo URLs)
    const pkgRaw = await fsp.readFile(path.join(rootDir, "package.json"), "utf8").catch(() => null);
    if (pkgRaw) {
      try {
        const pkg = JSON.parse(pkgRaw) as { homepage?: string };
        if (pkg.homepage && !/github\.com|gitlab\.com|npmjs\.com/i.test(pkg.homepage)) {
          const origin = normalizeSiteOrigin(pkg.homepage);
          if (origin) return origin;
        }
      } catch {
        // ignore invalid json
      }
    }
  }
  return null;
}

export function candidateRoots(absDir: string, maxParents = 2): string[] {
  const roots = [absDir];
  let cur = absDir;
  for (let i = 0; i < maxParents; i++) {
    const parent = path.dirname(cur);
    if (parent === cur) break;
    roots.push(parent);
    cur = parent;
  }
  return roots;
}

async function readPkgDeps(rootDir: string): Promise<Set<string>> {
  const raw = await fsp.readFile(path.join(rootDir, "package.json"), "utf8").catch(() => null);
  if (!raw) return new Set();
  try {
    const pkg = JSON.parse(raw) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    return new Set([...Object.keys(pkg.dependencies ?? {}), ...Object.keys(pkg.devDependencies ?? {})]);
  } catch {
    return new Set();
  }
}

function existsAny(rootDir: string, relPaths: string[]): boolean {
  return relPaths.some((rel) => {
    try {
      return fs.statSync(path.join(rootDir, rel)).isFile();
    } catch {
      return false;
    }
  });
}

function existsDir(rootDir: string, relPath: string): boolean {
  try {
    return fs.statSync(path.join(rootDir, relPath)).isDirectory();
  } catch {
    return false;
  }
}

function collectMetadataFiles(rootDir: string, rule: FrameworkRule): string[] {
  const found: string[] = [];
  for (const rel of rule.layoutCandidates) {
    try {
      if (fs.statSync(path.join(rootDir, rel)).isFile()) found.push(rel);
    } catch {
      // skip
    }
  }
  // For Astro, also grab any *.astro in src/layouts/
  if (rule.id === "astro" && found.length === 0) {
    try {
      const entries = fs.readdirSync(path.join(rootDir, "src/layouts"));
      for (const e of entries) {
        if (e.endsWith(".astro")) found.push(`src/layouts/${e}`);
      }
    } catch {
      // skip
    }
  }
  return found.slice(0, 6);
}

function findPublicDir(rootDir: string, candidates: string[]): string | null {
  for (const dir of candidates) {
    if (existsDir(rootDir, dir)) return dir;
  }
  return null;
}

function normalizeLogicalRoute(pagePath: string): string {
  let clean = pagePath.split(/[?#]/, 1)[0];
  if (isHttpUrl(clean)) {
    try {
      clean = new URL(clean).pathname;
    } catch {
      // keep
    }
  }
  clean = clean.replace(/\/index\.html?$/i, "").replace(/\.html?$/i, "");
  return clean === "" ? "/" : clean.startsWith("/") ? clean : `/${clean}`;
}

function findDynamicSubdirs(dir: string): string[] {
  try {
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isDirectory() && e.name.startsWith("[") && e.name.endsWith("]"))
      .map((e) => e.name);
  } catch {
    return [];
  }
}

function findDynamicFiles(dir: string, exts: string[]): string[] {
  try {
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter(
        (e) =>
          e.isFile() &&
          e.name.startsWith("[") &&
          exts.some((ext) => e.name.endsWith(ext)),
      )
      .map((e) => e.name);
  } catch {
    return [];
  }
}
