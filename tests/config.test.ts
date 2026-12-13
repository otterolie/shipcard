import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { audit, ConfigError, loadConfig, validateConfig } from "../src/index.js";
import { cleanupTempDirs, CLI_PATH, execFileAsync, GOOD_PNG, makeTempDir } from "./helpers.js";

afterEach(cleanupTempDirs);

const pageHtml = (title: string, url: string) => `<!doctype html><html lang="en"><head>
  <title>${title}</title>
  <meta property="og:title" content="${title}" />
  <meta property="og:description" content="Acme ships fast link preview checks for every developer and team." />
  <meta property="og:image" content="https://acme.example/og.png" />
  <meta property="og:image:alt" content="Acme preview" />
  <meta name="twitter:card" content="summary_large_image" />
  <link rel="canonical" href="${url}" />
</head><body></body></html>`;

describe("config file loading and validation", () => {
  it("loads shipcard.config.json, falls back to package.json#shipcard, and lets CLI flags override config", async () => {
    const dir = await makeTempDir("shipcard-cfg-");
    await fs.mkdir(path.join(dir, "dist", "legal"), { recursive: true });
    await fs.writeFile(path.join(dir, "dist", "og.png"), GOOD_PNG);
    await fs.writeFile(path.join(dir, "dist", "index.html"), pageHtml("Acme: fast link previews", "https://acme.example/"));
    await fs.writeFile(
      path.join(dir, "dist", "legal", "privacy.html"),
      pageHtml("Privacy Policy | Acme", "https://acme.example/legal/privacy"),
    );

    await fs.writeFile(
      path.join(dir, "shipcard.config.json"),
      JSON.stringify({
        target: "./dist",
        siteUrl: "https://acme.example",
        offline: true,
        failBelow: 90,
        platforms: { skip: ["mastodon"], require: ["pinterest"] },
        overrides: [{ files: ["/legal/**"], suppress: ["jsonld-missing"] }],
      }),
    );

    const loaded = await loadConfig({ cwd: dir });
    expect(loaded?.config.target).toBe("./dist");
    expect(loaded?.config.failBelow).toBe(90);

    // --print-config reflects config + CLI overrides
    const { stdout: printed } = await execFileAsync(
      process.execPath,
      [CLI_PATH, "--print-config", "--fail-below", "75"],
      { cwd: dir },
    );
    const merged = JSON.parse(printed);
    expect(merged.target).toBe("./dist");
    expect(merged.offline).toBe(true);
    expect(merged.failBelow).toBe(75); // CLI overrode config 90

    // Audit applies platforms.skip, platforms.require (pinterest -> warning), and per-path overrides
    const report = await audit(path.join(dir, "dist"), {
      offline: true,
      platforms: loaded!.config.platforms,
      overrides: loaded!.config.overrides,
    });
    const home = report.pages.find((p) => p.path === "/index.html")!;
    const legal = report.pages.find((p) => p.path === "/legal/privacy.html")!;

    expect(home.platforms.some((p) => p.platform === "mastodon")).toBe(false);
    const pin = home.platforms.find((p) => p.platform === "pinterest")!;
    expect(pin.warnings.find((w) => w.code === "pinterest-image-not-vertical")?.severity).toBe("warning");
    expect(home.warnings.some((w) => w.code === "jsonld-missing")).toBe(true);
    expect(legal.warnings.some((w) => w.code === "jsonld-missing")).toBe(false);

    // package.json#shipcard works when shipcard.config.json is absent
    await fs.rm(path.join(dir, "shipcard.config.json"));
    await fs.writeFile(
      path.join(dir, "package.json"),
      JSON.stringify({ name: "demo", shipcard: { offline: true, failOn: "fail" } }),
    );
    const fromPkg = await loadConfig({ cwd: dir });
    expect(fromPkg?.config.failOn).toBe("fail");
  });

  it("exits 2 naming the bad key when config is invalid", async () => {
    expect(() => validateConfig({ bogusKey: true }, "shipcard.config.json")).toThrow(ConfigError);

    const dir = await makeTempDir("shipcard-cfg-bad-");
    await fs.writeFile(
      path.join(dir, "shipcard.config.json"),
      JSON.stringify({ failBelow: 150 }),
    );
    const err = await execFileAsync(process.execPath, [CLI_PATH, "--json"], { cwd: dir }).catch((e) => e);
    expect(err.code).toBe(2);
    const parsed = JSON.parse(err.stdout);
    expect(parsed.error.code).toBe("bad-config");
    expect(parsed.error.message).toContain("failBelow");
  });
});
