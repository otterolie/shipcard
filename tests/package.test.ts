import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { llmsTxtProblems, lookupCode } from "../src/index.js";

const read = (file: string) => fs.readFileSync(file, "utf8");

describe("files shipped for AI tools", () => {
  it("publishes llms.txt, the agent skill, the Claude plugin manifest, server.json and the docs", () => {
    const pkg = JSON.parse(read("package.json")) as {
      name: string;
      mcpName: string;
      version: string;
      files: string[];
    };
    expect(pkg.files).toEqual(
      expect.arrayContaining(["llms.txt", "skills", ".claude-plugin", "server.json", "docs"]),
    );
    expect(pkg.mcpName).toBe("io.github.otterolie/shipcard");

    const plugin = JSON.parse(read(".claude-plugin/plugin.json")) as {
      name: string;
      version: string;
      skills: string;
      mcpServers: { shipcard: { args: string[] } };
    };
    expect(plugin.name).toBe("shipcard");
    expect(plugin.version).toBe(pkg.version);
    expect(plugin.skills).toBe("./skills/");
    expect(plugin.mcpServers.shipcard.args).toContain("mcp");

    const cursor = JSON.parse(read(".cursor-plugin/plugin.json")) as typeof plugin & { logo: string };
    expect(cursor.name).toBe("shipcard");
    expect(cursor.version).toBe(pkg.version);
    expect(cursor.skills).toBe(plugin.skills);
    expect(cursor.mcpServers).toEqual(plugin.mcpServers);
    expect(fs.existsSync(cursor.logo)).toBe(true);

    const gemini = JSON.parse(read("gemini-extension.json")) as typeof plugin;
    expect(gemini.name).toBe("shipcard");
    expect(gemini.version).toBe(pkg.version);
    expect(gemini.mcpServers).toEqual(plugin.mcpServers);

    const marketplace = JSON.parse(read(".claude-plugin/marketplace.json")) as {
      name: string;
      metadata: { version: string };
      plugins: Array<{ name: string; source: string; version: string }>;
    };
    expect(marketplace.name).toBe("shipcard");
    expect(marketplace.metadata.version).toBe(pkg.version);
    expect(marketplace.plugins[0]).toMatchObject({
      name: "shipcard",
      source: "./",
      version: pkg.version,
    });

    const server = JSON.parse(read("server.json")) as {
      name: string;
      description: string;
      version: string;
      repository: { url: string; source: string };
      packages: Array<{
        registryType: string;
        identifier: string;
        version: string;
        transport: { type: string };
        packageArguments: Array<{ type: string; value: string }>;
      }>;
    };
    expect(server.name).toBe(pkg.mcpName);
    expect(server.version).toBe(pkg.version);
    expect(server.description.length).toBeLessThanOrEqual(100);
    expect(server.repository.source).toBe("github");
    expect(server.packages[0]).toMatchObject({
      registryType: "npm",
      identifier: pkg.name,
      version: pkg.version,
      transport: { type: "stdio" },
      packageArguments: [{ type: "positional", value: "mcp" }],
    });
  });

  it("has an llms.txt that passes shipcard's own llms.txt check", () => {
    expect(llmsTxtProblems(read("llms.txt"))).toEqual([]);
  });

  it("has a skill with a name and a description", () => {
    const skill = read("skills/shipcard/SKILL.md");
    expect(skill).toMatch(/^---\nname: shipcard\ndescription: .{80,}\n---\n/);
  });

  it("only names warning codes and flags that exist", () => {
    const skill = read("skills/shipcard/SKILL.md");
    const codes = [...skill.matchAll(/^- `([a-z-]+)`:/gm)].map((m) => m[1] as string);
    expect(codes.length).toBeGreaterThan(0);
    for (const code of codes) expect(lookupCode(code).exact, code).toBeTruthy();
    const help = read("src/cli/args.ts");
    for (const [flag] of skill.matchAll(/--[a-z][a-z-]+/g)) expect(help, flag).toContain(flag);
  });

  it("installs what its commands need, on every Node version it says it supports", () => {
    type Manifest = {
      engines: { node: string };
      dependencies: Record<string, string>;
      optionalDependencies?: Record<string, string>;
      peerDependencies?: Record<string, string>;
    };
    const pkg = JSON.parse(read("package.json")) as Manifest;
    // `npx @otterolie/shipcard og-image` and the MCP tool have no project to install this in.
    expect(pkg.optionalDependencies).toHaveProperty("@resvg/resvg-js");
    // npm refuses to install next to another version of a peer, even an optional one.
    expect(pkg.peerDependencies).toBeUndefined();

    const lowest = (range: string) => Number(/^>=(\d+)/.exec(range)?.[1]);
    for (const name of Object.keys({ ...pkg.dependencies, ...pkg.optionalDependencies })) {
      const { engines } = JSON.parse(read(`node_modules/${name}/package.json`)) as Manifest;
      const needs = Math.min(...engines.node.split("||").map((r) => Number(/\d+/.exec(r)?.[0])));
      expect(lowest(pkg.engines.node), `${name} needs Node ${engines.node}`).toBeGreaterThanOrEqual(needs);
    }
    const matrix = /node-version: \[(\d+)/.exec(read(".github/workflows/ci.yml"));
    expect(Number(matrix?.[1])).toBe(lowest(pkg.engines.node));
  });

  it("ships clean package metadata and valid dist exports", () => {
    const pkg = JSON.parse(read("package.json")) as {
      sideEffects?: boolean;
      bin?: Record<string, string>;
      exports?: Record<string, string | { import?: string; types?: string }>;
    };
    expect(pkg.sideEffects).toBe(false);

    for (const binFile of Object.values(pkg.bin ?? {})) {
      expect(fs.existsSync(binFile), binFile).toBe(true);
      expect(read(binFile).startsWith("#!/usr/bin/env node")).toBe(true);
    }
    for (const [subpath, target] of Object.entries(pkg.exports ?? {})) {
      if (subpath.includes("*")) continue;
      if (typeof target === "string") {
        expect(fs.existsSync(target), target).toBe(true);
      } else {
        if (target.import) expect(fs.existsSync(target.import), target.import).toBe(true);
        if (target.types) expect(fs.existsSync(target.types), target.types).toBe(true);
      }
    }
  });
});
