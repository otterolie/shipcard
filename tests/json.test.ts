import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { audit, toBriefReport, toJsonReport } from "../src/index.js";
import { cleanupTempDirs, CLI_PATH, execFileAsync, GOOD_PNG, makeTempDir } from "./helpers.js";

afterEach(cleanupTempDirs);

const BARE_PAGE = `<html><head><title>Pricing</title><meta property="og:image" content="/og.png"></head></html>`;

async function twoBarePages(): Promise<string> {
  const dir = await makeTempDir("shipcard-json-");
  await fs.mkdir(path.join(dir, "blog"));
  await fs.writeFile(path.join(dir, "index.html"), BARE_PAGE);
  await fs.writeFile(path.join(dir, "blog", "post.html"), BARE_PAGE);
  return dir;
}

describe("JSON report", () => {
  it("lists fixes on every page", async () => {
    const report = toJsonReport(await audit(await twoBarePages(), { offline: true }));
    for (const page of report.pages) {
      expect(page.fixes.map((f) => f.id)).toContain("fix-og-description");
    }
  });

  it("groups the same fix across pages into one action, biggest gain first", async () => {
    const dir = await twoBarePages();
    const report = toJsonReport(await audit(dir, { offline: true }));
    const description = report.actions.find((a) => a.id === "fix-og-description")!;
    expect(description.pages.sort()).toEqual(["/blog/post.html", "/index.html"]);
    expect(description.files).toHaveLength(2);
    expect(description.snippet).toContain('property="og:description"');

    const gains = report.actions.map((a) => a.weight * a.pages.length);
    expect(gains).toEqual([...gains].sort((a, b) => b - a));
  });

  it("gives every warning a hint", async () => {
    const report = await audit(await twoBarePages(), { offline: true });
    for (const w of report.pages.flatMap((p) => p.warnings)) {
      expect(w.hint, w.code).toBeTruthy();
    }
  });
});

describe("brief report", () => {
  it("keeps only what an agent needs to act", async () => {
    const brief = toBriefReport(await audit(await twoBarePages(), { offline: true }));
    expect(brief.schemaVersion).toBe("1");
    expect(brief.imageSpec?.width).toBe(1200);
    const page = brief.pages[0];
    expect(Object.keys(page).sort()).toEqual([
      "coverage",
      "fixes",
      "issues",
      "path",
      "score",
      "signals",
      "source",
      "status",
    ]);
    expect(page.issues.length).toBeGreaterThan(0);
    expect(page.issues.every((i) => i.severity !== "info")).toBe(true);
    expect(page.issues.map((i) => i.code)).toContain("missing-og-description");
  });

  it("groups per-page snippet fixes (canonical, og:title) into one action per fix id and honors failuresOnly", async () => {
    const dir = await makeTempDir("shipcard-brief-group-");
    for (let i = 0; i < 6; i++) {
      await fs.writeFile(
        path.join(dir, `page-${i}.html`),
        `<html><head><title>Unique Page Title ${i}</title></head></html>`,
      );
    }
    const report = await audit(dir, { offline: true });
    const brief = toBriefReport(report, { failuresOnly: true });
    const canonicalActions = brief.actions.filter((a) => a.id === "fix-canonical");
    expect(canonicalActions).toHaveLength(1);
    expect(canonicalActions[0].pages).toHaveLength(6);
    expect(brief.actions.some((a) => a.id === "fix-discovery-sitemap-missing")).toBe(true);
  });

  it("is printed by --brief", async () => {
    const { stdout } = await execFileAsync(process.execPath, [CLI_PATH, await twoBarePages(), "--brief", "--offline"]);
    const parsed = JSON.parse(stdout);
    expect(parsed.tool).toBe("shipcard");
    expect(parsed.actions.length).toBeGreaterThan(0);
    expect(parsed.pages[0].meta).toBeUndefined();
  });

  it("includes imageSpec when only whatsapp-image-too-large platform warning fires", async () => {
    const dir = await makeTempDir("shipcard-wa-spec-");
    await fs.writeFile(path.join(dir, "og.png"), Buffer.concat([GOOD_PNG, Buffer.alloc(700 * 1024)]));
    await fs.writeFile(
      path.join(dir, "index.html"),
      `<!doctype html><html lang="en"><head>
        <title>Acme: project boards for small teams</title>
        <meta property="og:title" content="Acme: project boards for small teams" />
        <meta property="og:description" content="Acme keeps client work, tasks and updates in one shared board for small teams." />
        <meta property="og:image" content="https://acme.example/og.png" />
        <meta property="og:image:alt" content="Acme preview" />
        <meta name="twitter:card" content="summary_large_image" />
        <link rel="canonical" href="https://acme.example/" />
      </head></html>`,
    );
    const report = await audit(dir, { offline: true });
    const brief = toBriefReport(report);
    expect(brief.imageSpec?.whatsappMaxBytes).toBe(600 * 1024);
  });
});
