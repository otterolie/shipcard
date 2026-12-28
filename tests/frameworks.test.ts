import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  audit,
  detectFramework,
  fixesForPage,
  inferSiteUrlFromProject,
  ogImageHint,
  renderTerminal,
  sourceFilesForPage,
  toBriefReport,
  toJsonReport,
} from "../src/index.js";
import { cleanupTempDirs, makeTempDir } from "./helpers.js";

afterEach(cleanupTempDirs);

async function project(files: Record<string, string>): Promise<string> {
  const dir = await makeTempDir("shipcard-fw-");
  for (const [file, text] of Object.entries(files)) {
    await fs.mkdir(path.dirname(path.join(dir, file)), { recursive: true });
    await fs.writeFile(path.join(dir, file), text);
  }
  return dir;
}

describe("framework detection and source-file mapping", () => {
  it.each([
    ["vite", "vite", "index.html"],
    ["nextjs-app", "next", "app/layout.tsx"],
    ["nextjs-pages", "next", "pages/_app.tsx"],
    ["astro", "astro", "src/pages/index.astro"],
    ["eleventy", "@11ty/eleventy", "_includes/base.njk"],
  ])("detects %s from package.json when there is no config file", async (id, dependency, source) => {
    const dir = await project({
      "package.json": JSON.stringify({ devDependencies: { [dependency]: "1.0.0" } }),
      [source]: "x",
      "dist/index.html": "<title>x</title>",
    });
    expect((await detectFramework(path.join(dir, "dist")))?.id).toBe(id);
  });

  it("does not take a test or demo dependency for the site's framework", async () => {
    const library = await project({
      "package.json": JSON.stringify({ devDependencies: { vite: "7", astro: "5", next: "16" } }),
      "dist/index.html": "<title>x</title>",
    });
    expect(await detectFramework(library)).toBeUndefined();

    const hugo = await project({
      "package.json": JSON.stringify({ devDependencies: { vite: "7" } }),
      "hugo.toml": "",
      "index.html": "x",
    });
    expect((await detectFramework(hugo))?.id).toBe("hugo");
  });

  it("detects Next.js App Router and maps static and dynamic routes to page.tsx + layout.tsx", async () => {
    const root = await makeTempDir("shipcard-fw-next-");
    await fs.mkdir(path.join(root, "app", "blog", "[slug]"), { recursive: true });
    await fs.mkdir(path.join(root, "public"), { recursive: true });
    await fs.mkdir(path.join(root, "out", "blog"), { recursive: true });
    await fs.writeFile(path.join(root, "next.config.mjs"), "export default { output: 'export' };");
    await fs.writeFile(path.join(root, "app", "layout.tsx"), "export default function Layout() {}");
    await fs.writeFile(path.join(root, "app", "page.tsx"), "export default function Home() {}");
    await fs.writeFile(path.join(root, "app", "blog", "[slug]", "page.tsx"), "export default function Post() {}");
    await fs.writeFile(path.join(root, "out", "index.html"), "<html><head><title>Home</title></head></html>");
    await fs.writeFile(path.join(root, "out", "blog", "launch.html"), "<html><head><title>Launch</title></head></html>");

    const fw = await detectFramework(path.join(root, "out"));
    expect(fw?.id).toBe("nextjs-app");
    expect(fw?.publicDir).toBe("public");
    expect(sourceFilesForPage(fw!, "/index.html")).toEqual(["app/page.tsx", "app/layout.tsx"]);
    expect(sourceFilesForPage(fw!, "/blog/launch.html")).toEqual([
      "app/blog/[slug]/page.tsx",
      "app/layout.tsx",
    ]);

    const brief = toBriefReport(await audit(path.join(root, "out"), { offline: true }));
    expect(brief.framework?.id).toBe("nextjs-app");
    const post = brief.pages.find((p) => p.path === "/blog/launch.html")!;
    expect(post.sourceFiles).toContain("app/blog/[slug]/page.tsx");
    expect(brief.actions.some((a) => a.sourceFiles?.includes("app/layout.tsx"))).toBe(true);
  });

  it("detects Astro, maps pages/layouts, and infers site URL from astro.config.mjs", async () => {
    const root = await makeTempDir("shipcard-fw-astro-");
    await fs.mkdir(path.join(root, "src", "layouts"), { recursive: true });
    await fs.mkdir(path.join(root, "src", "pages"), { recursive: true });
    await fs.mkdir(path.join(root, "dist"), { recursive: true });
    await fs.writeFile(
      path.join(root, "astro.config.mjs"),
      `export default { site: "https://astro-demo.dev" };\n`,
    );
    await fs.writeFile(path.join(root, "src", "layouts", "BaseLayout.astro"), "<html><head></head></html>");
    await fs.writeFile(path.join(root, "src", "pages", "pricing.astro"), "<BaseLayout/>");
    await fs.writeFile(path.join(root, "dist", "pricing.html"), "<html><head><title>Pricing</title></head></html>");

    const fw = await detectFramework(path.join(root, "dist"));
    expect(fw?.id).toBe("astro");
    expect(sourceFilesForPage(fw!, "/pricing.html")).toEqual([
      "src/pages/pricing.astro",
      "src/layouts/BaseLayout.astro",
    ]);
    expect(await inferSiteUrlFromProject(path.join(root, "dist"))).toBe("https://astro-demo.dev");
  });

  it("detects Vite and infers site URL from CNAME", async () => {
    const root = await makeTempDir("shipcard-fw-vite-");
    await fs.mkdir(path.join(root, "public"), { recursive: true });
    await fs.writeFile(path.join(root, "vite.config.ts"), "export default {};");
    await fs.writeFile(path.join(root, "index.html"), "<html></html>");
    await fs.writeFile(path.join(root, "public", "CNAME"), "docs.example.org\n");

    const fw = await detectFramework(root);
    expect(fw?.id).toBe("vite");
    expect(sourceFilesForPage(fw!, "/index.html")).toEqual(["index.html"]);
    expect(await inferSiteUrlFromProject(root)).toBe("https://docs.example.org");
  });

  it("detects SvelteKit and Nuxt", async () => {
    const sk = await makeTempDir("shipcard-fw-sk-");
    await fs.mkdir(path.join(sk, "src", "routes"), { recursive: true });
    await fs.mkdir(path.join(sk, "static"), { recursive: true });
    await fs.writeFile(path.join(sk, "svelte.config.js"), "export default {};");
    await fs.writeFile(path.join(sk, "src", "app.html"), "<html></html>");
    await fs.writeFile(path.join(sk, "src", "routes", "+layout.svelte"), "<slot/>");
    expect((await detectFramework(sk))?.id).toBe("sveltekit");
    expect((await detectFramework(sk))?.publicDir).toBe("static");

    const nuxt = await makeTempDir("shipcard-fw-nuxt-");
    await fs.mkdir(path.join(nuxt, "pages"), { recursive: true });
    await fs.writeFile(path.join(nuxt, "nuxt.config.ts"), "export default {};");
    await fs.writeFile(path.join(nuxt, "pages", "index.vue"), "<template/>");
    const nuxtFw = await detectFramework(nuxt);
    expect(nuxtFw?.id).toBe("nuxt");
    expect(sourceFilesForPage(nuxtFw!, "/index.html")).toContain("pages/index.vue");
  });

  it("includes framework-specific og:image creation guidance in terminal, --json, and --brief", async () => {
    // Next.js App Router
    const nextRoot = await makeTempDir("shipcard-fw-og-next-");
    await fs.mkdir(path.join(nextRoot, "app"), { recursive: true });
    await fs.mkdir(path.join(nextRoot, "out"), { recursive: true });
    await fs.writeFile(path.join(nextRoot, "next.config.mjs"), "export default { output: 'export' };");
    await fs.writeFile(path.join(nextRoot, "app", "layout.tsx"), "export default function Layout() {}");
    await fs.writeFile(path.join(nextRoot, "out", "index.html"), "<html><head><title>Acme Docs</title></head></html>");

    const nextReport = await audit(path.join(nextRoot, "out"), { offline: true });
    const nextFix = fixesForPage(nextReport.pages[0], nextReport).find((f) => f.id === "fix-og-image-combined");
    expect(nextFix?.how).toContain("app/opengraph-image.tsx");
    expect(nextFix?.explain).toContain("app/opengraph-image.tsx");
    expect(renderTerminal(nextReport, { color: false })).toContain("app/opengraph-image.tsx");
    expect(toJsonReport(nextReport).actions.find((a) => a.id === "fix-og-image-combined")?.how).toContain(
      "app/opengraph-image.tsx",
    );
    expect(toBriefReport(nextReport).pages[0].fixes.find((f) => f.id === "fix-og-image-combined")?.how).toContain(
      "app/opengraph-image.tsx",
    );

    // Nuxt & Hugo & Vite guidance
    expect(
      ogImageHint({ id: "nuxt", name: "Nuxt", rootDir: "/tmp", metadataFiles: [], publicDir: "public", hint: "" }),
    ).toContain("nuxt-og-image");
    expect(
      ogImageHint({ id: "hugo", name: "Hugo", rootDir: "/tmp", metadataFiles: [], publicDir: "static", hint: "" }),
    ).toContain("images:");
    expect(
      ogImageHint({ id: "astro", name: "Astro", rootDir: "/tmp", metadataFiles: [], publicDir: "public", hint: "" }),
    ).toContain("Astro.site");
    expect(
      ogImageHint({ id: "sveltekit", name: "SvelteKit", rootDir: "/tmp", metadataFiles: [], publicDir: "static", hint: "" }),
    ).toContain("static/og.png");
    expect(
      ogImageHint({ id: "vite", name: "Vite", rootDir: "/tmp", metadataFiles: [], publicDir: "public", hint: "" }),
    ).toContain("public/og.png");
  });
});
