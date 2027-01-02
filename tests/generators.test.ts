import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  assessImage,
  audit,
  generateLlmsTxt,
  generateOgImage,
  llmsTxtProblems,
  renderOgImageSvg,
} from "../src/index.js";
import { cleanupTempDirs, CLI_PATH, execFileAsync, GOOD_PNG, makeTempDir } from "./helpers.js";

afterEach(cleanupTempDirs);

describe("shipcard llms init", () => {
  it("generates a valid /llms.txt grouped by section that passes shipcard's own check", async () => {
    const root = await makeTempDir("shipcard-llms-");
    await fs.mkdir(path.join(root, "dist", "docs"), { recursive: true });
    await fs.mkdir(path.join(root, "dist", "blog"), { recursive: true });
    await fs.mkdir(path.join(root, "public"), { recursive: true });
    await fs.writeFile(path.join(root, "astro.config.mjs"), `export default { site: "https://acme.dev" };\n`);

    await fs.writeFile(
      path.join(root, "dist", "index.html"),
      `<!doctype html><html lang="en"><head>
        <title>Acme | Fast Tools</title>
        <meta property="og:site_name" content="Acme" />
        <meta property="og:description" content="Acme builds fast tools for small engineering teams." />
      </head></html>`,
    );
    await fs.writeFile(
      path.join(root, "dist", "docs", "quickstart.html"),
      `<!doctype html><html lang="en"><head>
        <title>Quickstart | Acme</title>
        <meta property="og:description" content="Install and run Acme in under two minutes." />
      </head></html>`,
    );
    await fs.writeFile(
      path.join(root, "dist", "blog", "launch.html"),
      `<!doctype html><html lang="en"><head>
        <title>Launch Post | Acme</title>
        <meta property="og:description" content="Why we built Acme from scratch." />
      </head></html>`,
    );
    await fs.writeFile(
      path.join(root, "dist", "404.html"),
      `<!doctype html><html lang="en"><head><title>404</title><meta name="robots" content="noindex" /></head></html>`,
    );

    const res = await generateLlmsTxt(root);
    expect(res.status).toBe("created");
    expect(res.outputPath).toBe(path.join(root, "public", "llms.txt"));
    expect(res.siteUrl).toBe("https://acme.dev");
    expect(res.siteUrlInferred).toBe(true);
    expect(res.problems).toEqual([]);
    expect(res.pagesIncluded).toBe(3);

    const written = await fs.readFile(res.outputPath, "utf8");
    expect(llmsTxtProblems(written)).toEqual([]);
    expect(written).toContain("# Acme");
    expect(written).toContain("> Acme builds fast tools for small engineering teams.");
    expect(written).toContain("## Documentation");
    expect(written).toContain("[Quickstart](https://acme.dev/docs/quickstart.html)");
    expect(written).toContain("## Blog");
    expect(written).not.toContain("404.html");

    // Re-running without --force leaves an edited file untouched
    await fs.writeFile(res.outputPath, "# Custom\n\n> Kept.\n\n- [Home](https://acme.dev/)\n");
    const skipped = await generateLlmsTxt(root);
    expect(skipped.status).toBe("skipped");

    // Re-running with --force overwrites it
    const updated = await generateLlmsTxt(root, { force: true });
    expect(updated.status).toBe("updated");
  });

  it("works via CLI (`shipcard llms init --dry-run --json`)", async () => {
    const dir = await makeTempDir("shipcard-llms-cli-");
    await fs.writeFile(
      path.join(dir, "index.html"),
      `<html lang="en"><head><title>Demo</title><meta name="description" content="Demo site description for testing llms init." /></head></html>`,
    );
    const { stdout } = await execFileAsync(process.execPath, [
      CLI_PATH,
      "llms",
      "init",
      dir,
      "--site-url",
      "https://demo.example",
      "--dry-run",
      "--json",
    ]);
    const parsed = JSON.parse(stdout);
    expect(parsed.dryRun).toBe(true);
    expect(parsed.problems).toEqual([]);
    expect(parsed.content).toContain("https://demo.example/");
    const exists = await fs.stat(path.join(dir, "llms.txt")).catch(() => null);
    expect(exists).toBeNull();
  });
});

describe("shipcard og-image", () => {
  it("generates a crisp 1200x630 PNG under 600 KB that passes assessImage with zero errors", async () => {
    const root = await makeTempDir("shipcard-og-");
    await fs.mkdir(path.join(root, "public"), { recursive: true });
    await fs.writeFile(path.join(root, "astro.config.mjs"), `export default { site: "https://acme.dev" };\n`);
    await fs.writeFile(
      path.join(root, "package.json"),
      JSON.stringify({ name: "acme-studio", description: "Design and ship better cards in one command." }),
    );

    const res = await generateOgImage(root, {
      theme: "dark",
      accent: "#10b981",
      eyebrow: "Open Source",
    });

    expect(res.status).toBe("created");
    expect(res.outputPath).toBe(path.join(root, "public", "og.png"));
    expect(res.width).toBe(1200);
    expect(res.height).toBe(630);
    expect(res.sizeBytes).toBeGreaterThan(5000);
    expect(res.sizeBytes).toBeLessThan(600 * 1024);
    expect(res.assessment?.found).toBe(true);
    expect(res.assessment?.width).toBe(1200);
    expect(res.assessment?.height).toBe(630);
    expect(res.assessment?.format).toBe("png");
    expect(res.assessment?.meetsRecommended).toBe(true);
    expect(res.assessment?.whatsappSafe).toBe(true);
    expect(res.snippet).toContain('content="https://acme.dev/og.png"');

    // Double-check directly via assessImage
    const checked = await assessImage(res.outputPath);
    expect(checked.warnings.filter((w) => w.severity === "error")).toEqual([]);
    expect(checked.meetsRecommended).toBe(true);
  });

  it("writes app/opengraph-image.png for Next.js App Router projects and supports SVG + logo embedding", async () => {
    const root = await makeTempDir("shipcard-og-next-");
    await fs.mkdir(path.join(root, "app"), { recursive: true });
    await fs.writeFile(path.join(root, "next.config.mjs"), "export default {};\n");
    const logoPath = path.join(root, "logo.png");
    await fs.writeFile(logoPath, GOOD_PNG);

    const res = await generateOgImage(root, {
      title: "Next App Launch",
      subtitle: "Automatic Open Graph images for every deploy.",
      site: "nextapp.dev",
      theme: "light",
      logo: logoPath,
    });
    expect(res.outputPath).toBe(path.join(root, "app", "opengraph-image.png"));
    expect(res.snippet).toContain("Next.js App Router automatically wires");
    expect(res.assessment?.width).toBe(1200);

    // SVG export works for all themes
    const svg = renderOgImageSvg({
      title: "Gradient Theme Headline That Wraps Cleanly Across Multiple Lines",
      subtitle: "A short description explaining what the product does for teams.",
      site: "shipcard.dev",
      theme: "gradient",
      accent: "#f97316",
    });
    expect(svg).toContain('width="1200"');
    expect(svg).toContain('height="630"');
    expect(svg).toContain("shipcard.dev");
  });

  it("works end-to-end via CLI and passes audit() on the generated site", async () => {
    const dir = await makeTempDir("shipcard-og-cli-");
    const { stdout } = await execFileAsync(process.execPath, [
      CLI_PATH,
      "og-image",
      dir,
      "--title",
      "Launch Ready Site",
      "--subtitle",
      "Social cards and AI discoverability verified before deploy.",
      "--site",
      "launch.example",
      "--site-url",
      "https://launch.example",
      "--json",
    ]);
    const parsed = JSON.parse(stdout);
    expect(parsed.status).toBe("created");
    expect(parsed.assessment.meetsRecommended).toBe(true);

    // Wire the generated image into index.html and verify audit() scores 100
    await fs.writeFile(
      path.join(dir, "index.html"),
      `<!doctype html><html lang="en"><head>
        <title>Launch Ready Site</title>
        <meta property="og:title" content="Launch Ready Site" />
        <meta property="og:description" content="Social cards and AI discoverability verified before deploy." />
        ${parsed.snippet}
        <link rel="canonical" href="https://launch.example/" />
      </head><body></body></html>`,
    );
    const report = await audit(dir, { offline: true, siteUrl: "https://launch.example" });
    expect(report.summary.score).toBe(100);
    expect(report.pages[0].image?.width).toBe(1200);
    expect(report.pages[0].image?.height).toBe(630);
  });
});

describe("shipcard shrink", () => {
  it("reports clear errors for missing files and missing optional sharp dependency", async () => {
    const dir = await makeTempDir("shipcard-shrink-");
    const missing = await execFileAsync(process.execPath, [
      CLI_PATH,
      "shrink",
      path.join(dir, "nope.png"),
      "--json",
    ]).catch((e) => e);
    expect(missing.code).toBe(2);
    expect(JSON.parse(missing.stdout).error.message).toContain("Image file not found");

    const imgPath = path.join(dir, "big.png");
    await fs.writeFile(imgPath, GOOD_PNG);
    const noSharp = await execFileAsync(process.execPath, [
      CLI_PATH,
      "shrink",
      imgPath,
      "--json",
    ]).catch((e) => e);
    expect(noSharp.code).toBe(2);
    const errPayload = JSON.parse(noSharp.stdout);
    expect(errPayload.error.code).toBe("shrink-failed");
    expect(errPayload.error.message).toContain("sharp");
    expect(errPayload.error.message).toContain("hall-of-shame");
  });
});
