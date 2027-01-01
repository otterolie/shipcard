import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { handleMcpMessage, MCP_TOOLS } from "../src/index.js";
import { cleanupTempDirs, CLI_PATH, GOOD_PNG, makeTempDir, tempSite } from "./helpers.js";

afterEach(cleanupTempDirs);

describe("MCP server protocol", () => {
  it("handles initialize, ping, and tools/list", async () => {
    const init = await handleMcpMessage({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2025-03-26" },
    });
    expect(init?.result).toMatchObject({
      protocolVersion: "2025-03-26",
      serverInfo: { name: "shipcard" },
    });

    const ping = await handleMcpMessage({ jsonrpc: "2.0", id: 2, method: "ping" });
    expect(ping?.result).toEqual({});

    const notif = await handleMcpMessage({ jsonrpc: "2.0", method: "notifications/initialized" });
    expect(notif).toBeNull();

    const list = await handleMcpMessage({ jsonrpc: "2.0", id: 3, method: "tools/list" });
    const tools = (list?.result as { tools: typeof MCP_TOOLS }).tools;
    expect(tools.map((t) => t.name)).toEqual([
      "audit_site",
      "audit_url",
      "check_image",
      "explain_code",
      "compare_reports",
      "generate_og_image",
      "generate_llms_txt",
    ]);
  });

  it("executes audit_site, check_image, explain_code, and compare_reports tools", async () => {
    const dir = await tempSite();
    const auditResp = await handleMcpMessage({
      jsonrpc: "2.0",
      id: 10,
      method: "tools/call",
      params: { name: "audit_site", arguments: { target: dir, offline: true } },
    });
    const auditText = (auditResp?.result as { content: Array<{ text: string }> }).content[0].text;
    const brief = JSON.parse(auditText);
    expect(brief.tool).toBe("shipcard");
    expect(brief.schemaVersion).toBe("1");
    expect(brief.actions.length).toBeGreaterThan(0);

    const imgFile = path.join(dir, "good.png");
    await fs.writeFile(imgFile, GOOD_PNG);
    const imgResp = await handleMcpMessage({
      jsonrpc: "2.0",
      id: 11,
      method: "tools/call",
      params: { name: "check_image", arguments: { source: imgFile } },
    });
    const imgJson = JSON.parse((imgResp?.result as { content: Array<{ text: string }> }).content[0].text);
    expect(imgJson.meetsRecommended).toBe(true);
    expect(imgJson.width).toBe(1200);

    const expResp = await handleMcpMessage({
      jsonrpc: "2.0",
      id: 12,
      method: "tools/call",
      params: { name: "explain_code", arguments: { code: "spa-client-only-shell" } },
    });
    const expJson = JSON.parse((expResp?.result as { content: Array<{ text: string }> }).content[0].text);
    expect(expJson.code).toBe("spa-client-only-shell");
    expect(expJson.fix).toContain("static HTML");

    const goldResp = await handleMcpMessage({
      jsonrpc: "2.0",
      id: 13,
      method: "tools/call",
      params: { name: "explain_code", arguments: { code: "Gold" } },
    });
    expect((goldResp?.result as { content: Array<{ text: string }> }).content[0].text).toContain("og-image-alt-missing");

    const beforePath = path.join(dir, "before.json");
    const afterPath = path.join(dir, "after.json");
    await fs.writeFile(beforePath, auditText);
    await fs.writeFile(afterPath, auditText);
    const cmpResp = await handleMcpMessage({
      jsonrpc: "2.0",
      id: 13,
      method: "tools/call",
      params: { name: "compare_reports", arguments: { beforePath, afterPath } },
    });
    const cmpJson = JSON.parse((cmpResp?.result as { content: Array<{ text: string }> }).content[0].text);
    expect(cmpJson.diff.score.delta).toBe(0);
    expect(cmpJson.diff.newIssues).toEqual([]);

    const ogResp = await handleMcpMessage({
      jsonrpc: "2.0",
      id: 14,
      method: "tools/call",
      params: {
        name: "generate_og_image",
        arguments: { target: dir, title: "MCP Generated Card", site: "mcp.example", force: true },
      },
    });
    const ogJson = JSON.parse((ogResp?.result as { content: Array<{ text: string }> }).content[0].text);
    expect(ogJson.status).toBe("updated");
    expect(ogJson.assessment.meetsRecommended).toBe(true);

    const llmsResp = await handleMcpMessage({
      jsonrpc: "2.0",
      id: 15,
      method: "tools/call",
      params: {
        name: "generate_llms_txt",
        arguments: { target: dir, siteUrl: "https://mcp.example", force: true },
      },
    });
    const llmsJson = JSON.parse((llmsResp?.result as { content: Array<{ text: string }> }).content[0].text);
    expect(llmsJson.status).toBe("created");
    expect(llmsJson.problems).toEqual([]);
  });

  it("speaks JSON-RPC over stdio when invoked as `shipcard mcp`", async () => {
    const child = spawn(process.execPath, [CLI_PATH, "mcp"], { stdio: ["pipe", "pipe", "pipe"] });
    const responses: string[] = [];
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => responses.push(chunk));

    child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }) + "\n");
    child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }) + "\n");
    child.stdin.end();

    const code = await new Promise<number | null>((resolve) => child.on("close", resolve));
    expect(code).toBe(0);
    const lines = responses.join("").trim().split("\n").map((l) => JSON.parse(l));
    expect(lines).toHaveLength(2);
    expect(lines[0].result.serverInfo.name).toBe("shipcard");
    expect(lines[1].result.tools.length).toBe(MCP_TOOLS.length);
  });

  it("auto-loads shipcard.config.json in audit_site (honoring ignore, platforms, overrides)", async () => {
    const dir = await makeTempDir("shipcard-mcp-cfg-");
    await fs.mkdir(path.join(dir, "dist", "admin"), { recursive: true });
    await fs.mkdir(path.join(dir, "dist", "legal"), { recursive: true });
    await fs.writeFile(path.join(dir, "dist", "og.png"), GOOD_PNG);
    const pageHtml = (title: string, url: string) => `<!doctype html><html lang="en"><head>
      <title>${title}</title>
      <meta property="og:title" content="${title}" />
      <meta property="og:description" content="Acme ships fast link preview checks for every developer and team." />
      <meta property="og:image" content="https://acme.example/og.png" />
      <meta property="og:image:alt" content="Acme preview" />
      <meta name="twitter:card" content="summary_large_image" />
      <link rel="canonical" href="${url}" />
    </head></html>`;
    await fs.writeFile(path.join(dir, "dist", "index.html"), pageHtml("Acme Home Page", "https://acme.example/"));
    await fs.writeFile(path.join(dir, "dist", "admin", "secret.html"), "<html><head></head></html>");
    await fs.writeFile(path.join(dir, "dist", "legal", "terms.html"), pageHtml("Acme Terms of Use", "https://acme.example/legal/terms"));

    await fs.writeFile(
      path.join(dir, "shipcard.config.json"),
      JSON.stringify({
        target: "./dist",
        offline: true,
        ignore: ["/admin/**"],
        platforms: { require: ["pinterest"] },
        overrides: [{ files: ["/legal/**"], suppress: ["pinterest-image-not-vertical"] }],
      }),
    );

    const resp = await handleMcpMessage({
      jsonrpc: "2.0",
      id: 21,
      method: "tools/call",
      params: { name: "audit_site", arguments: { target: path.join(dir, "dist"), failuresOnly: false } },
    });
    const brief = JSON.parse((resp?.result as { content: Array<{ text: string }> }).content[0].text);
    // /admin/secret.html ignored via shipcard.config.json
    expect(brief.summary.pagesScanned).toBe(2);
    expect(brief.skipped).toEqual([{ path: "/admin/secret.html", reason: "ignored" }]);
    // Pinterest upgraded to warning on /index.html via platforms.require, suppressed on /legal/terms.html via overrides
    const home = brief.pages.find((p: { path: string }) => p.path === "/index.html");
    const legal = brief.pages.find((p: { path: string }) => p.path === "/legal/terms.html");
    expect(home.issues.some((i: { code: string }) => i.code === "pinterest-image-not-vertical")).toBe(true);
    expect(legal.issues.some((i: { code: string }) => i.code === "pinterest-image-not-vertical")).toBe(false);
  });

  it("rejects malformed JSON-RPC requests and non-object tool arguments cleanly", async () => {
    const badArgs = await handleMcpMessage({
      jsonrpc: "2.0",
      id: 30,
      method: "tools/call",
      params: { name: "explain_code", arguments: "not-an-object" as unknown as Record<string, unknown> },
    });
    expect(badArgs?.error?.code).toBe(-32602);

    const child = spawn(process.execPath, [CLI_PATH, "mcp"], { stdio: ["pipe", "pipe", "pipe"] });
    const responses: string[] = [];
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => responses.push(chunk));
    child.stdin.write("null\n");
    child.stdin.write("42\n");
    child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 31, method: "ping" }) + "\n");
    child.stdin.end();

    const code = await new Promise<number | null>((resolve) => child.on("close", resolve));
    expect(code).toBe(0);
    const lines = responses.join("").trim().split("\n").map((l) => JSON.parse(l));
    expect(lines).toHaveLength(3);
    expect(lines[0].error.code).toBe(-32600);
    expect(lines[1].error.code).toBe(-32600);
    expect(lines[2].result).toEqual({});
  });
});

describe("tool calls from agents", () => {
  const call = async (name: string, args: Record<string, unknown>) => {
    const res = await handleMcpMessage({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } });
    const result = res?.result as { isError?: boolean; content: Array<{ text: string }> };
    return { isError: !!result.isError, text: result.content[0].text, data: JSON.parse(result.content[0].text) };
  };

  it.each([
    ["audit_site", { path: "./dist" }, "Unknown argument: path. Valid arguments: target,"],
    ["audit_site", { maxPages: "5" }, "maxPages must be an integer."],
    ["audit_site", { ignore: [1] }, "ignore must be an array of strings."],
    ["audit_url", {}, "url is required."],
    ["audit", {}, "Unknown tool: audit. Available tools: audit_site,"],
  ])("rejects %s %j", async (name, args, message) => {
    const { isError, data } = await call(name, args);
    expect(isError).toBe(true);
    expect(data.error).toContain(message);
  });

  it("keeps a large site small, worst pages first, and says what was cut", async () => {
    const dir = await makeTempDir("shipcard-mcp-large-");
    const og = '<meta property="og:title" content="A reasonable page title">';
    await Promise.all(
      Array.from({ length: 300 }, (_, i) =>
        fs.writeFile(path.join(dir, `p${i}.html`), `<html><head>${i === 299 ? "" : og}</head></html>`),
      ),
    );
    const { text, data } = await call("audit_site", { target: dir, siteUrl: null });
    expect(data.summary.pagesScanned).toBe(300);
    expect(data.pages).toHaveLength(15);
    expect(data.pages[0].path).toBe("/p299.html");
    expect(data.truncated).toContainEqual({ list: "pages", shown: 15, total: 300 });
    expect(data.truncated.map((t: { list: string }) => t.list)).toContain("actions[].pages");
    expect(text.length).toBeLessThan(80_000);
  });

  it("leaves small reports whole", async () => {
    const dir = await makeTempDir("shipcard-mcp-small-");
    await fs.writeFile(path.join(dir, "index.html"), "<html></html>");
    expect((await call("audit_site", { target: dir })).data.truncated).toBeUndefined();
  });
});
