import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  audit,
  detectFramework,
  inferSiteUrlFromProject,
  sourceFilesForPage,
  toBriefReport,
} from "../src/index.js";
import { cleanupTempDirs, makeTempDir } from "./helpers.js";

afterEach(cleanupTempDirs);

describe("framework detection and source-file mapping", () => {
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
});
