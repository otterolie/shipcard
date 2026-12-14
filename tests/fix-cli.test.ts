import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { audit, fixSite, unifiedDiff } from "../src/index.js";
import { cleanupTempDirs, CLI_PATH, execFileAsync, GOOD_PNG, makeTempDir } from "./helpers.js";

afterEach(cleanupTempDirs);

describe("shipcard fix", () => {
  it("prints a unified diff and touches nothing with --dry-run, then applies safe fixes and skips placeholders", async () => {
    const dir = await makeTempDir("shipcard-fix-");
    await fs.writeFile(path.join(dir, "og.png"), GOOD_PNG);

    // Good sibling page supplies a working og:image so fixable.html has a real image to reuse
    await fs.writeFile(
      path.join(dir, "index.html"),
      `<!doctype html><html lang="en"><head>
  <title>Acme: fast link previews for teams</title>
  <meta property="og:title" content="Acme: fast link previews for teams" />
  <meta property="og:description" content="Acme validates every Open Graph and X card before you ship to production." />
  <meta property="og:image" content="https://acme.example/og.png" />
  <meta property="og:image:alt" content="Acme preview" />
  <meta name="twitter:card" content="summary_large_image" />
  <link rel="canonical" href="https://acme.example/" />
</head><body></body></html>`,
    );

    // Fixable page: has real <title> and <meta name="description"> so og:title, og:description,
    // og:image (from sibling), og:image:alt, twitter:card, and canonical are all safe to splice!
    const fixableOriginal = `<!doctype html><html lang="en"><head>
  <title>Pricing | Acme Platform</title>
  <meta name="description" content="Simple transparent plans for teams shipping web apps and docs sites." />
</head><body></body></html>`;
    await fs.writeFile(path.join(dir, "pricing.html"), fixableOriginal);

    // Page needing copy: no description at all -> og:description would require a bracketed placeholder
    const bareOriginal = `<!doctype html><html lang="en"><head>
  <title>Vite App</title>
</head><body></body></html>`;
    await fs.writeFile(path.join(dir, "bare.html"), bareOriginal);

    // 1. --dry-run prints unified diff and leaves files untouched
    const { stdout: dryOut } = await execFileAsync(process.execPath, [
      CLI_PATH,
      "fix",
      dir,
      "--dry-run",
      "--site-url",
      "https://acme.example",
    ]);
    expect(dryOut).toContain("[dry-run]");
    expect(dryOut).toContain("--- a/pricing.html");
    expect(dryOut).toContain("+++ b/pricing.html");
    expect(dryOut).toContain("needs your copy");
    expect(await fs.readFile(path.join(dir, "pricing.html"), "utf8")).toBe(fixableOriginal);
    expect(await fs.readFile(path.join(dir, "bare.html"), "utf8")).toBe(bareOriginal);

    // 2. Real run applies all safe fixes and never writes bracketed placeholders
    const result = await fixSite(dir, { siteUrl: "https://acme.example" });
    expect(result.filesChanged).toBe(2);
    const bareHtml = await fs.readFile(path.join(dir, "bare.html"), "utf8");
    expect(bareHtml).not.toMatch(/\[Page title|\[What this page offers|\[your-domain\.com\]/);
    const bareOutcome = result.pages.find((p) => p.path === "/bare.html")!;
    expect(bareOutcome.needsCopy.length).toBeGreaterThan(0);

    // 3. Re-auditing pricing.html clears all fixable issues (score 100!)
    const afterAudit = await audit(dir, { offline: true, siteUrl: "https://acme.example" });
    const pricing = afterAudit.pages.find((p) => p.path === "/pricing.html")!;
    expect(pricing.score).toBe(100);
    expect(pricing.status).toBe("pass");
  });

  it("returns an empty unifiedDiff when before and after are identical", () => {
    expect(unifiedDiff("index.html", "same\n", "same\n")).toBe("");
  });
});
