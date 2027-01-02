import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { initAgentSetup } from "../src/index.js";
import { cleanupTempDirs, CLI_PATH, execFileAsync, makeTempDir } from "./helpers.js";

afterEach(cleanupTempDirs);

describe("shipcard init", () => {
  it("creates .mcp.json and .agents/skills/shipcard/SKILL.md and is idempotent", async () => {
    const dir = await makeTempDir("shipcard-init-");
    const first = await initAgentSetup(dir);
    expect(first.actions.map((a) => [a.file, a.status])).toEqual([
      [".mcp.json", "created"],
      [".agents/skills/shipcard/SKILL.md", "created"],
    ]);

    const mcp = JSON.parse(await fs.readFile(path.join(dir, ".mcp.json"), "utf8"));
    expect(mcp.mcpServers.shipcard.args).toEqual(["-y", "@otterolie/shipcard", "mcp"]);

    const second = await initAgentSetup(dir);
    expect(second.actions.every((a) => a.status === "unchanged")).toBe(true);
  });

  it("merges into existing .mcp.json without removing other servers and appends to AGENTS.md", async () => {
    const dir = await makeTempDir("shipcard-init-merge-");
    await fs.writeFile(
      path.join(dir, ".mcp.json"),
      JSON.stringify({ mcpServers: { other: { command: "echo", args: ["hi"] } } }, null, 2),
    );
    await fs.writeFile(path.join(dir, "AGENTS.md"), "# Existing Guide\n");

    const res = await initAgentSetup(dir, { mcp: true, skill: true, agents: true });
    expect(res.actions.find((a) => a.file === ".mcp.json")?.status).toBe("updated");
    expect(res.actions.find((a) => a.file === "AGENTS.md")?.status).toBe("updated");

    const mcp = JSON.parse(await fs.readFile(path.join(dir, ".mcp.json"), "utf8"));
    expect(mcp.mcpServers.other).toBeDefined();
    expect(mcp.mcpServers.shipcard).toBeDefined();

    const agents = await fs.readFile(path.join(dir, "AGENTS.md"), "utf8");
    expect(agents).toContain("# Existing Guide");
    expect(agents).toContain("@otterolie/shipcard");
  });

  it("supports --dry-run and CLI invocation", async () => {
    const dir = await makeTempDir("shipcard-init-dry-");
    const { stdout } = await execFileAsync(process.execPath, [
      CLI_PATH,
      "init",
      dir,
      "--all",
      "--dry-run",
      "--json",
    ]);
    const parsed = JSON.parse(stdout);
    expect(parsed.dryRun).toBe(true);
    expect(parsed.actions).toHaveLength(5);
    expect(parsed.actions.map((a: { file: string }) => a.file)).toEqual([
      ".mcp.json",
      ".agents/skills/shipcard/SKILL.md",
      "AGENTS.md",
      "shipcard.config.json",
      ".github/workflows/shipcard.yml",
    ]);
    const exists = await fs.stat(path.join(dir, ".mcp.json")).catch(() => null);
    expect(exists).toBeNull();
  });

  it("scaffolds shipcard.config.json and .github/workflows/shipcard.yml with --config and --ci", async () => {
    const dir = await makeTempDir("shipcard-init-cfg-ci-");
    await fs.writeFile(path.join(dir, "astro.config.mjs"), `export default { site: "https://acme.dev" };\n`);

    const { stdout } = await execFileAsync(process.execPath, [
      CLI_PATH,
      "init",
      dir,
      "--config",
      "--ci",
      "--json",
    ]);
    const parsed = JSON.parse(stdout);
    expect(parsed.framework).toBe("Astro");
    expect(parsed.actions.map((a: { file: string; status: string }) => [a.file, a.status])).toEqual([
      ["shipcard.config.json", "created"],
      [".github/workflows/shipcard.yml", "created"],
    ]);

    const cfg = JSON.parse(await fs.readFile(path.join(dir, "shipcard.config.json"), "utf8"));
    expect(cfg.$schema).toBe("https://otterolie.github.io/shipcard/schema/config.schema.json");
    expect(cfg.target).toBe("./dist");
    expect(cfg.siteUrl).toBe("https://acme.dev");
    expect(cfg.offline).toBe(true);
    expect(cfg.failOn).toBe("fail");

    const wf = await fs.readFile(path.join(dir, ".github/workflows/shipcard.yml"), "utf8");
    expect(wf).toContain("uses: otterolie/shipcard-action@v1\n        with:\n          target: ./dist\n          fail-on: fail");

    // Idempotent on second run
    const second = await initAgentSetup(dir, { config: true, ci: true });
    expect(second.actions.every((a) => a.status === "unchanged")).toBe(true);
  });

  it("points Next.js projects at the project folder, because most have no ./out", async () => {
    const dir = await makeTempDir("shipcard-init-next-");
    await fs.mkdir(path.join(dir, "app"));
    await fs.writeFile(path.join(dir, "package.json"), JSON.stringify({ dependencies: { next: "16" } }));
    await execFileAsync(process.execPath, [CLI_PATH, "init", dir, "--all"]);
    expect(JSON.parse(await fs.readFile(path.join(dir, "shipcard.config.json"), "utf8")).target).toBe(".");
    expect(await fs.readFile(path.join(dir, ".github", "workflows", "shipcard.yml"), "utf8")).toContain("target: .\n");
  });
});
